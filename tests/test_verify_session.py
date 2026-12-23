"""確認用の、使い捨ての署名の鍵と、利用者の券（scripts/verify_session.py。#54 段階2）。AWSには接続しない。"""

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from toio_racer.api import handler
from toio_racer.api.auth import AuthError, verify_session

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("verify_session_script", ROOT / "scripts" / "verify_session.py")
script = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(script)


def test_secret_is_random_and_long_enough():
    a, b = script.new_secret(), script.new_secret()
    assert a != b and len(a) == 64 and int(a, 16) >= 0


def test_token_is_the_verify_user_and_short_lived():
    secret = script.new_secret()
    token, expires = script.make_token(secret, now=1_000_000)
    claims = verify_session(token, secret, now=1_000_100)
    assert claims["sub"] == "verify:bot" and not claims["sub"].startswith("google:")  # 本番の利用者とは、重ならない
    assert expires == 1_000_000 + script.VERIFY_TTL_SECONDS and script.VERIFY_TTL_SECONDS <= 15 * 60
    with pytest.raises(AuthError):
        verify_session(token, secret, now=expires + 1)  # 期限が過ぎれば、通らない


def test_a_token_is_only_valid_for_its_own_key():
    token, _ = script.make_token(script.new_secret())
    with pytest.raises(AuthError):
        verify_session(token, script.new_secret())  # 別の鍵（本番の鍵を含む）では、通らない


def test_short_secret_is_refused():
    with pytest.raises(ValueError):
        script.make_token("short")


def run(*args, env=None):
    return subprocess.run([sys.executable, str(ROOT / "scripts" / "verify_session.py"), *args],
                          capture_output=True, text=True, env={**os.environ, **(env or {})}, check=False)


def test_cli_prints_only_the_requested_value():
    secret = run("secret").stdout.strip()
    assert len(secret) == 64
    out = run("token", env={"VERIFY_SESSION_SECRET": secret})
    assert out.returncode == 0 and out.stdout.count(".") == 2 and secret not in out.stdout  # 券に、鍵は含まれない
    assert run("token", env={"VERIFY_SESSION_SECRET": ""}).returncode == 2
    assert run("nope").returncode == 2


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


def test_login_workflow_never_prints_the_key_and_always_discards_it():
    text = (ROOT / ".github" / "workflows" / "aws-verify-login.yml").read_text(encoding="utf-8")
    assert "workflow_dispatch" in text and "push:" not in text  # 手動だけ
    assert text.index('echo "::add-mask::$SECRET"') < text.index("put-item")  # 書く前に、隠す
    assert "::add-mask::$TOKEN" in text
    assert "echo \"$SECRET\"" not in text and "echo $SECRET" not in text and "SECRET\" >>" not in text
    assert "toio-lab-verify-api" in text and "toio-lab-api" not in text.replace("toio-lab-verify-api", "")  # 本番には、書かない
    tail = text[text.index("鍵を捨てる"):]
    assert "if: always()" in tail and "delete-item" in tail  # 失敗しても、鍵を捨てる
    assert json.dumps(None) and "verify:bot" in text
