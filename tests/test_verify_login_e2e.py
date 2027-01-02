"""ログイン後の流れをブラウザで通す確認（#54 段階3）の、静的な検証。

実際のブラウザ・AWSは、手動のworkflow（aws-verify-login）で動かす。ここでは、
スクリプトと、workflowの組み立て（順序・鍵を捨てる・券を出さない）が崩れないことを守る。
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "e2e-login.js"
WORKFLOW = ROOT / ".github" / "workflows" / "aws-verify-login.yml"


def _steps():
    data = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    return data["jobs"]["login"]["steps"]


def _index(steps, needle):
    for i, s in enumerate(steps):
        if needle in (s.get("name") or "") or needle in (s.get("run") or ""):
            return i
    raise AssertionError(f"ステップが見つかりません: {needle}")


@pytest.mark.skipif(shutil.which("node") is None, reason="nodeが無い")
def test_script_has_valid_syntax_and_refuses_missing_arguments():
    assert subprocess.run(["node", "--check", str(SCRIPT)], check=False).returncode == 0
    r = subprocess.run(["node", str(SCRIPT)], capture_output=True, text=True, check=False)
    assert r.returncode == 2  # 引数が無ければ、ブラウザを起動せずに、使い方を出して終わる


def test_script_never_prints_the_token():
    text = SCRIPT.read_text(encoding="utf-8")
    assert "readFileSync(tokenFile" in text  # 券は、ファイルから読む（引数・環境変数では、受け取らない）
    for line in text.splitlines():
        if "console." in line or "ok(" in line:
            assert "token" not in line.lower().replace("tokenfile", ""), line  # 券を、表示・記録の行に出さない


def test_script_checks_the_whole_flow():
    text = SCRIPT.read_text(encoding="utf-8")
    for needle in ("#train-form", "#start", "COMPLETED", ".run-total", "/results.html", ".mine-tag", "verify:bot"):
        assert needle in text, needle  # 学習の依頼→結果が出る→走行結果に出る、の各段階を見ている
    assert "toio-session" in text  # 画面の保存領域（SESSION_KEY）へ、券を入れる


def test_workflow_runs_browser_flow_before_discarding_the_key():
    steps = _steps()
    build = _index(steps, "画面をビルドする")
    serve = _index(steps, "画面を配信する")
    browser = _index(steps, "e2e-login.js")
    discard = _index(steps, "鍵を捨てる")
    assert build < serve < browser < discard  # 鍵が生きている間に、確認が終わる
    assert steps[discard].get("if") == "always()"  # 失敗しても、鍵を捨てる
    assert "verify_session.py remove" in steps[discard]["run"]


def test_workflow_builds_against_the_verify_api_only():
    steps = _steps()
    build = steps[_index(steps, "画面をビルドする")]
    env = build["env"]
    assert env["VITE_API_URL"] == "${{ env.URL }}"  # 確認用のAPI（本番ではない）
    assert env["VITE_GOOGLE_CLIENT_ID"].startswith("verify-dummy")  # 本番のクライアントIDを使わない
    text = WORKFLOW.read_text(encoding="utf-8")
    assert "GOOGLE_OAUTH_CLIENT_ID" not in text and "toio-lab-api" not in text.replace("toio-lab-verify-api", "")
    assert re.search(r"--port 4173", text)  # 確認用のAPIが許す送信元（localhost:4173）と同じ


def test_workflow_has_a_time_limit():
    data = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    assert data["jobs"]["login"]["timeout-minutes"] <= 40  # 学習の待ち（14分）より長く、暴走しない長さ


def test_playwright_is_loaded_only_after_the_arguments_are_checked():
    """CIの単体テストの環境には、Playwrightが無い。引数が足りないときは、読み込む前に、使い方を出して終わる。"""
    text = SCRIPT.read_text(encoding="utf-8")
    assert text.index("process.exit(2)") < text.index('require("playwright")')


def test_it_waits_for_the_own_run_tag_and_explains_a_miss():
    """自分の学習は、固定コースの表のあとに、APIから読み込まれる。数える前に、出るまで待つ。出ない場合は、どの版にあるかを示す。"""
    text = SCRIPT.read_text(encoding="utf-8")
    wait = text.index('waitForSelector("#table .mine-tag"')
    count = text.index('const mine = await pg.locator("#table .mine-tag").count()')
    assert wait < count
    assert "出る版" in text


def test_cd_runs_the_login_check_after_publishing_only_for_a_new_release():
    """#54 段階4。新しいバージョンが出たときだけ、公開（画面）のあとで、ログイン後の確認を呼ぶ。公開は、止めない。"""
    cd = (ROOT / ".github" / "workflows" / "cd.yml").read_text(encoding="utf-8")
    block = cd[cd.index("  verify-login:"):]
    assert "needs: [release, deploy]" in block  # 公開のあとに動く（確認が失敗しても、公開は、終わっている）
    assert "needs.release.outputs.new_release_published == 'true'" in block
    assert "uses: ./.github/workflows/aws-verify-login.yml" in block
    assert "secrets: inherit" in block
    assert "verify-login" not in cd[: cd.index("  verify-login:")]  # 公開（deploy）は、確認を待たない
    login = (ROOT / ".github" / "workflows" / "aws-verify-login.yml").read_text(encoding="utf-8")
    assert "workflow_call:" in login and "workflow_dispatch:" in login  # 手動でも、動かせる


TRAINING_WAIT = ROOT / "scripts" / "training-wait.js"


def _training_wait(expr):
    code = f"const t = require({json.dumps(str(TRAINING_WAIT))}); console.log(JSON.stringify({expr}));"
    r = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


@pytest.mark.skipif(shutil.which("node") is None, reason="nodeが無い")
def test_retry_only_when_the_time_limit_is_hit_and_only_once():
    # 実行環境が遅くて、実行時間の上限に達したときだけ、もう1回、依頼し直す（#737）
    assert _training_wait("[t.shouldRetry('BUDGET_EXCEEDED', 1), t.shouldRetry('BUDGET_EXCEEDED', 2)]") == [True, False]
    assert _training_wait("t.MAX_ATTEMPTS") == 2


@pytest.mark.skipif(shutil.which("node") is None, reason="nodeが無い")
def test_real_failures_are_not_retried_and_still_stop_the_wait():
    # 失敗・中止は、本当の失敗の可能性がある。やり直さず、待つのもやめる
    assert _training_wait("['FAILED', 'CANCELLED', 'COMPLETED', 'RUNNING', 'QUEUED'].map((s) => t.shouldRetry(s, 1))") == [False] * 5
    assert _training_wait("t.FAILED") == ["FAILED", "CANCELLED", "BUDGET_EXCEEDED"]


def test_script_retries_through_the_helper_and_reports_the_attempt():
    text = SCRIPT.read_text(encoding="utf-8")
    assert 'require("./training-wait")' in text
    assert "shouldRetry(card.status, attempt)" in text
    assert "before.add(card.id)" in text  # 止まったカードを、次の「新しいカード」から除く
    assert "依頼 ${attempt}回目" in text  # 再依頼したことが、結果の行に出る
