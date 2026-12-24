"""CD（mainの配信）の失敗を、イシューで知らせるjobの静的な確認（#390）。GitHubにもAWSにも接続しない。"""

import shutil
import subprocess
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[1]
CD = Path(".github") / "workflows" / "cd.yml"
PATCH = ROOT / ".github" / "pending-workflow-patches" / "390.patch"
NOTIFY = {"notify-failure", "notify-recovered"}


@pytest.fixture(scope="module")
def jobs(tmp_path_factory):
    """パッチの適用前は、一時のコピーに当てた結果を、適用後は、cd.ymlそのものを確かめる。"""
    path = ROOT / CD
    if "notify-failure:" not in path.read_text(encoding="utf-8"):
        work = tmp_path_factory.mktemp("cd")
        (work / CD).parent.mkdir(parents=True)
        shutil.copy(path, work / CD)
        subprocess.run(["git", "apply", str(PATCH)], cwd=work, check=True)
        path = work / CD
    return yaml.safe_load(path.read_text(encoding="utf-8"))["jobs"]


@pytest.mark.parametrize("name", sorted(NOTIFY))
def test_notify_jobs_wait_for_every_cd_job(jobs, name):
    # CDにjobを足したとき、needsへの追加を忘れると、そのjobの失敗に気づけない
    assert set(jobs[name]["needs"]) == set(jobs) - NOTIFY


def test_failure_is_reported_with_the_minimum_permissions(jobs):
    job = jobs["notify-failure"]
    assert "failure()" in job["if"]
    assert job["permissions"] == {"issues": "write", "actions": "read"}
    (step,) = job["steps"]
    assert "/actions/notify-cd-failure@v" in step["uses"]
    assert step["with"].get("status", "failure") == "failure"
    assert "ready-for-auto" not in str(step["with"])  # 自動着手の対象にしない


def test_recovery_is_recorded_even_when_the_login_check_is_skipped(jobs):
    job = jobs["notify-recovered"]
    # success() は、needsにskippedがあると成り立たない。リリースの無いマージ（docsなど）では、verify-login がskippedになる
    assert "!failure()" in job["if"] and "!cancelled()" in job["if"]
    assert "success()" not in job["if"]
    assert job["permissions"] == {"issues": "write"}
    (step,) = job["steps"]
    assert "/actions/notify-cd-failure@v" in step["uses"]
    assert step["with"]["status"] == "success"
