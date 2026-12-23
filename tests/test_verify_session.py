"""確認用の、使い捨ての署名の鍵と、利用者の券（scripts/verify_session.py。#54 段階2）。AWSには接続しない。"""

import importlib.util
from pathlib import Path

import pytest

from toio_racer.api import handler
from toio_racer.api.auth import AuthError, verify_session

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("verify_session_script", ROOT / "scripts" / "verify_session.py")
script = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(script)


class FakeDynamo:
    """DynamoDBの代わり。書かれた鍵を、テストだけが読める。"""

    def __init__(self):
        self.items = {}

    def put_item(self, *, TableName, Item):  # noqa: N803  boto3の引数名
        self.items[(TableName, Item["pk"]["S"])] = Item["value"]["S"]

    def delete_item(self, *, TableName, Key):  # noqa: N803
        self.items.pop((TableName, Key["pk"]["S"]), None)


def test_install_writes_a_random_key_and_a_token_signed_by_it(tmp_path):
    db, out = FakeDynamo(), tmp_path / "token"
    script.install("verify-secrets", str(out), client=db, now=1_000_000)
    key = db.items[("verify-secrets", "session-secret")]
    assert len(key) == 64 and int(key, 16) >= 0
    claims = verify_session(out.read_text(encoding="utf-8"), key, now=1_000_100)
    assert claims["sub"] == "verify:bot" and not claims["sub"].startswith("google:")  # 本番の利用者とは、重ならない
    assert claims["exp"] == 1_000_000 + script.VERIFY_TTL_SECONDS and script.VERIFY_TTL_SECONDS <= 15 * 60


def test_each_install_makes_a_new_key(tmp_path):
    db = FakeDynamo()
    script.install("t", str(tmp_path / "a"), client=db)
    first = db.items[("t", "session-secret")]
    script.install("t", str(tmp_path / "b"), client=db)
    assert db.items[("t", "session-secret")] != first  # 使い回さない


def test_the_key_never_leaves_the_process(tmp_path, capsys):
    db, out = FakeDynamo(), tmp_path / "token"
    script.install("t", str(out), client=db)
    key = db.items[("t", "session-secret")]
    captured = capsys.readouterr()
    assert key not in captured.out + captured.err  # 標準出力・標準エラーに、出さない
    assert key not in out.read_text(encoding="utf-8")  # 券のファイルにも、鍵そのものは入らない
    assert oct(out.stat().st_mode & 0o777) == "0o600"  # 券は、本人だけが読める


def test_token_is_short_lived_and_only_valid_for_its_own_key():
    key = "a" * 64
    token, expires = script.make_token(key, now=1_000_000)
    with pytest.raises(AuthError):
        verify_session(token, "b" * 64, now=1_000_100)  # 別の鍵（本番の鍵を含む）では、通らない
    with pytest.raises(AuthError):
        verify_session(token, key, now=expires + 1)  # 期限が過ぎれば、通らない


def test_short_key_is_refused():
    with pytest.raises(ValueError):
        script.make_token("short")


def test_remove_deletes_the_key():
    db = FakeDynamo()
    db.items[("t", "session-secret")] = "k" * 64
    script.remove("t", client=db)
    assert ("t", "session-secret") not in db.items
    script.remove("t", client=db)  # 無くても、失敗しない


def test_the_script_has_no_way_to_print_a_key():
    text = (ROOT / "scripts" / "verify_session.py").read_text(encoding="utf-8")
    assert "print(" not in text and "VERIFY_SESSION_SECRET" not in text  # 鍵を出す経路を、持たない


def test_refresh_seconds_is_zero_by_default_and_tolerates_bad_values():
    assert handler.refresh_seconds({}) == 0.0  # 本番は、今までどおり（起動ごとに1回だけ読む）
    assert handler.refresh_seconds({"CONFIG_REFRESH_SECONDS": "5"}) == 5.0
    assert handler.refresh_seconds({"CONFIG_REFRESH_SECONDS": "abc"}) == 0.0
    assert handler.refresh_seconds({"CONFIG_REFRESH_SECONDS": "-3"}) == 0.0


def _event():
    return {"requestContext": {"http": {"method": "GET", "path": "/me"}}, "headers": {}}


def test_config_is_read_once_by_default_and_reread_when_asked(monkeypatch):
    loads = []
    monkeypatch.setattr(handler, "config_from_env", lambda: loads.append(1) or handler.Config("s", lambda _t: {}, None))
    monkeypatch.setattr(handler, "handle", lambda event, config: {"statusCode": 200})
    now = [1000.0]
    monkeypatch.setattr(handler.time, "time", lambda: now[0])
    monkeypatch.setattr(handler, "_CONFIG", None)
    monkeypatch.delenv("CONFIG_REFRESH_SECONDS", raising=False)
    handler.lambda_handler(_event(), None)
    now[0] += 3600
    handler.lambda_handler(_event(), None)
    assert len(loads) == 1  # 既定は、読み直さない
    monkeypatch.setenv("CONFIG_REFRESH_SECONDS", "5")
    handler.lambda_handler(_event(), None)
    assert len(loads) == 2  # 読み込みから、間隔より長くたっている。読み直す
    now[0] += 4
    handler.lambda_handler(_event(), None)
    assert len(loads) == 2  # 間隔の前は、読み直さない
    now[0] += 2
    handler.lambda_handler(_event(), None)
    assert len(loads) == 3  # 間隔が過ぎたら、読み直す（差し替えた鍵が、効く）


def test_login_workflow_never_handles_the_key_and_always_discards_it():
    text = (ROOT / ".github" / "workflows" / "aws-verify-login.yml").read_text(encoding="utf-8")
    assert "workflow_dispatch" in text and "push:" not in text  # 手動だけ
    assert "verify_session.py install" in text and "::add-mask::$TOKEN" in text
    assert "$SECRET" not in text and "${SECRET" not in text and "put-item" not in text  # 鍵は、workflowの外へ出ない・直接触れない
    assert "toio-lab-verify-api" in text and "toio-lab-api" not in text.replace("toio-lab-verify-api", "")  # 本番には、書かない
    tail = text[text.index("鍵を捨てる"):]
    assert "if: always()" in tail and "verify_session.py remove" in tail  # 失敗しても、鍵を捨てる
    assert "verify:bot" in text
