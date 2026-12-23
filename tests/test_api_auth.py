"""ログインの認証（#55）のテスト。Googleには接続しない（検証は、差し替える）。"""

import base64
import json

import pytest

from toio_racer.api.auth import (
    AuthError, exchange_google_token, google_verifier, issue_session, verify_session,
)
from toio_racer.api.handler import Config, config_from_env, handle, normalize_path

SECRET = "test-secret-not-real"


def _fake_google(claims):
    def verify(token):
        if token != "good-google-token":
            raise ValueError("署名が違う")
        return claims
    return verify


CLAIMS = {"sub": "1234567890", "email": "someone@example.com", "name": "テスト 太郎", "aud": "client-id",
          "picture": "https://lh3.googleusercontent.com/a/test-photo=s96-c"}
CONFIG = Config(session_secret=SECRET, verify_google=_fake_google(CLAIMS))


def _event(method, path, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return {"requestContext": {"http": {"method": method, "path": path}}, "rawPath": path, "headers": headers}


def test_session_roundtrip_and_expiry():
    token, expires = issue_session("google:1", SECRET, now=1000)
    assert verify_session(token, SECRET, now=1001)["sub"] == "google:1"
    assert expires == 1000 + 30 * 24 * 3600
    with pytest.raises(AuthError, match="有効期限"):
        verify_session(token, SECRET, now=expires)


def test_session_rejects_wrong_secret_tampering_and_garbage():
    token, _ = issue_session("google:1", SECRET, now=1000)
    with pytest.raises(AuthError):
        verify_session(token, "other-secret", now=1001)
    head, payload, sig = token.split(".")
    forged = base64.urlsafe_b64encode(json.dumps({"sub": "google:2", "exp": 9_999_999_999}).encode()).rstrip(b"=").decode()
    with pytest.raises(AuthError):
        verify_session(f"{head}.{forged}.{sig}", SECRET, now=1001)
    for bad in ["", "a.b", "a.b.c", "....", "x" * 50]:
        with pytest.raises(AuthError):
            verify_session(bad, SECRET, now=1001)


def test_session_rejects_alg_none():
    header = base64.urlsafe_b64encode(json.dumps({"alg": "none"}).encode()).rstrip(b"=").decode()
    payload = base64.urlsafe_b64encode(json.dumps({"sub": "google:1", "exp": 9_999_999_999}).encode()).rstrip(b"=").decode()
    with pytest.raises(AuthError):
        verify_session(f"{header}.{payload}.", SECRET, now=1)


def test_empty_secret_is_refused():
    with pytest.raises(ValueError):
        issue_session("google:1", "")
    with pytest.raises(AuthError):
        verify_session("a.b.c", "")
    with pytest.raises(ValueError):
        google_verifier("")


def test_exchange_returns_user_id_without_personal_information():
    result = exchange_google_token("good-google-token", _fake_google(CLAIMS), SECRET, now=1000)
    assert result["user_id"] == "google:1234567890"
    text = json.dumps(result, ensure_ascii=False)
    assert "someone@example.com" not in text and "テスト" not in text  # メールアドレス・名前は返さない（残すのは、サーバー側の利用記録だけ）
    assert result["picture"] == CLAIMS["picture"]  # 写真の場所は、端末へ返す（サーバーには保存しない。#273）
    assert verify_session(result["session_token"], SECRET, now=1001)["sub"] == "google:1234567890"


def test_exchange_fails_for_invalid_google_token_without_leaking_reason():
    with pytest.raises(AuthError) as e:
        exchange_google_token("bad", _fake_google(CLAIMS), SECRET)
    assert "署名が違う" not in str(e.value)
    with pytest.raises(AuthError):
        exchange_google_token("", _fake_google(CLAIMS), SECRET)
    with pytest.raises(AuthError):  # subが無い
        exchange_google_token("good-google-token", _fake_google({"email": "x@example.com"}), SECRET)


def test_handler_login_flow_and_me():
    res = handle(_event("POST", "/auth/session", "good-google-token"), CONFIG)
    assert res["statusCode"] == 200 and res["headers"]["cache-control"] == "no-store"
    body = json.loads(res["body"])
    me = handle(_event("GET", "/me", body["session_token"]), CONFIG)
    assert me["statusCode"] == 200 and json.loads(me["body"]) == {"user_id": "google:1234567890"}
    assert "someone@example.com" not in res["body"] + me["body"]


def test_handler_requires_login_and_rejects_bad_tokens():
    assert handle(_event("GET", "/me"), CONFIG)["statusCode"] == 401
    assert handle(_event("GET", "/me", "not-a-session"), CONFIG)["statusCode"] == 401
    assert handle(_event("POST", "/auth/session", "bad"), CONFIG)["statusCode"] == 401
    # Googleのトークンを、セッションの代わりに使えない
    assert handle(_event("GET", "/me", "good-google-token"), CONFIG)["statusCode"] == 401
    assert handle(_event("GET", "/unknown"), CONFIG)["statusCode"] == 404


def test_handler_accepts_lowercase_authorization_header():
    event = _event("POST", "/auth/session")
    event["headers"] = {"authorization": "bearer good-google-token"}
    assert handle(event, CONFIG)["statusCode"] == 200


def test_config_reads_the_session_secret_from_the_table_when_given():
    calls = []

    def fake_fetch(table):
        calls.append(table)
        return "secret-from-table"

    env = {"SESSION_SECRET_TABLE": "my-table", "SESSION_SECRET": "ignored", "GOOGLE_CLIENT_ID": "client-id"}
    config = config_from_env(env, fetch_secret=fake_fetch)
    assert config.session_secret == "secret-from-table" and calls == ["my-table"]  # テーブルがあれば、テーブルを使う


def test_config_falls_back_to_the_plain_secret_for_local_use():
    config = config_from_env({"SESSION_SECRET": "local-secret", "GOOGLE_CLIENT_ID": "client-id"}, fetch_secret=lambda _: 1 / 0)
    assert config.session_secret == "local-secret"


def test_path_is_normalized_so_a_function_url_with_a_trailing_slash_still_works():
    assert normalize_path("//me") == "/me" and normalize_path("/me/") == "/me" and normalize_path("") == "/"
    assert normalize_path("/auth//session") == "/auth/session"
    # 関数URLは、末尾が「/」で終わる。そのあとに「/me」を足すと、「//me」になる
    assert handle(_event("GET", "//me"), CONFIG)["statusCode"] == 401  # 見つからない（404）ではなく、ログインが必要（401）
    assert handle(_event("POST", "//auth/session/", "bad"), CONFIG)["statusCode"] == 401
    login = handle(_event("POST", "//auth/session", "good-google-token"), CONFIG)
    assert login["statusCode"] == 200
    assert handle(_event("GET", "/me/", json.loads(login["body"])["session_token"]), CONFIG)["statusCode"] == 200
    assert handle(_event("GET", "//unknown"), CONFIG)["statusCode"] == 404


@pytest.mark.parametrize("picture", [
    "http://lh3.googleusercontent.com/a/x",              # httpは、通さない
    "https://evil.example.com/a/x",                      # Googleの画像のサーバー以外
    "https://lh3.googleusercontent.com.evil.example/a",  # 見た目だけ似たホスト
    "https://user:pw@lh3.googleusercontent.com/a/x",     # 認証情報つき
    "javascript:alert(1)", "", None, 123,
])
def test_unsafe_picture_is_not_returned(picture):
    claims = {**CLAIMS, "picture": picture}
    result = exchange_google_token("good-google-token", _fake_google(claims), SECRET)
    assert "picture" not in result


def test_login_records_who_used_it_only_on_the_server_side():
    records = []
    config = Config(session_secret=SECRET, verify_google=_fake_google(CLAIMS),
                    usage_log=lambda event, user_id, **f: records.append((event, user_id, f)))
    res = handle(_event("POST", "/auth/session", "good-google-token"), config)
    assert res["statusCode"] == 200
    assert records == [("login", "google:1234567890", {"name": "テスト 太郎", "email": "someone@example.com"})]
    assert "someone@example.com" not in res["body"] and "テスト" not in res["body"]  # 利用者へは、返らない
    assert not any("picture" in f or "googleusercontent" in str(f) for _, _, f in records)  # 写真は、記録しない
