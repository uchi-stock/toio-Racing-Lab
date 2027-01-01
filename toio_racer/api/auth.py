"""ログインの認証（#55）。

流れ:
1. 画面が、Googleのログインで、IDトークンを受け取る（初回だけ）
2. ``POST /auth/session`` に、IDトークンを渡す。バックエンドが検証し、自社のセッショントークンを返す
3. 以降のAPIは、セッショントークン（HS256のJWT）で認証する。Googleとの通信は要らない

利用者の識別は、Googleのユーザーid（``sub``）だけを使う。名前・メールアドレスは、セッションに入れない・返さない。
サーバー側への保存は、``on_login`` の呼び出し先（利用記録と ``UserTable``。#273・#686）が行う。
署名鍵（``SESSION_SECRET``）は、環境変数から渡す。コードやリポジトリには、置かない。
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from collections.abc import Callable
from urllib.parse import urlsplit

SESSION_TTL_SECONDS = 30 * 24 * 3600  # セッションの有効期間（30日）
USER_ID_PREFIX = "google:"


class AuthError(Exception):
    """認証に失敗した（401にする）。メッセージは、利用者へ返してよい内容だけにする。"""


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(signing_input: str, secret: str) -> str:
    return _b64(hmac.new(secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest())


def issue_session(user_id: str, secret: str, *, ttl: int = SESSION_TTL_SECONDS, now: float | None = None) -> tuple[str, int]:
    """セッショントークン（HS256のJWT）を発行する。戻り値は（トークン, 有効期限のUNIX秒）。"""
    if not secret:
        raise ValueError("署名鍵が空です")
    issued = int(time.time() if now is None else now)
    expires = issued + ttl
    header = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64(json.dumps({"sub": user_id, "iat": issued, "exp": expires}, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}"
    return f"{signing_input}.{_sign(signing_input, secret)}", expires


def verify_session(token: str, secret: str, *, now: float | None = None) -> dict:
    """セッショントークンを検証し、中身（``sub`` など）を返す。署名・期限・形式が違えば ``AuthError``。"""
    if not secret:
        raise AuthError("認証の設定がありません")
    parts = (token or "").split(".")
    if len(parts) != 3:
        raise AuthError("ログインが必要です")
    header_b64, payload_b64, signature = parts
    try:
        header = json.loads(_unb64(header_b64))
        payload = json.loads(_unb64(payload_b64))
    except (ValueError, UnicodeDecodeError) as e:
        raise AuthError("ログインが必要です") from e
    # alg=none や、別のアルゴリズムへのすり替えを、受け付けない
    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise AuthError("ログインが必要です")
    expected = _sign(f"{header_b64}.{payload_b64}", secret)
    if not hmac.compare_digest(expected, signature):
        raise AuthError("ログインが必要です")
    if not isinstance(payload, dict) or not isinstance(payload.get("sub"), str) or not payload["sub"]:
        raise AuthError("ログインが必要です")
    exp = payload.get("exp")
    current = time.time() if now is None else now
    if not isinstance(exp, (int, float)) or current >= exp:
        raise AuthError("ログインの有効期限が切れました。もう一度ログインしてください")
    return payload


def google_verifier(client_id: str) -> Callable[[str], dict]:
    """GoogleのIDトークンを検証する関数を作る（``google-auth`` を、使うときだけ読み込む）。

    ``audience`` にクライアントidを指定するため、ほかのサービス向けのトークンは、受け付けない。
    """
    if not client_id:
        raise ValueError("GoogleのクライアントIDが空です")

    def verify(id_token: str) -> dict:
        from google.auth.transport import requests as g_requests  # noqa: PLC0415
        from google.oauth2 import id_token as g_id_token  # noqa: PLC0415

        return g_id_token.verify_oauth2_token(id_token, g_requests.Request(), client_id)

    return verify


PICTURE_HOST_SUFFIX = ".googleusercontent.com"


def safe_picture_url(claims: dict) -> str | None:
    """Googleの写真の場所。Googleの画像のサーバー（https）のものだけを通す。サーバーには保存しない（#273）。"""
    url = claims.get("picture") if isinstance(claims, dict) else None
    if not isinstance(url, str) or len(url) > 500:
        return None
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host.endswith(PICTURE_HOST_SUFFIX) or parts.username or parts.password:
        return None
    return url


def exchange_google_token(id_token: str, verify_google: Callable[[str], dict], secret: str,
                          *, now: float | None = None,
                          on_login: Callable[[str, dict], None] | None = None) -> dict:
    """GoogleのIDトークンを検証し、セッションを発行する。

    返すのは、セッションと、写真の場所（あれば）だけ。名前・メールアドレスは、返さない。
    ``on_login`` には、（利用者の識別子, Googleの情報）を渡す。サーバー側の利用記録と ``UserTable`` に使う（#273・#686）。
    """
    if not id_token:
        raise AuthError("ログインが必要です")
    try:
        claims = verify_google(id_token)
    except Exception as e:  # noqa: BLE001  検証の失敗の理由（署名・期限・audience）は、利用者へ返さない
        raise AuthError("Googleのログインを確認できませんでした") from e
    sub = claims.get("sub") if isinstance(claims, dict) else None
    if not isinstance(sub, str) or not sub:
        raise AuthError("Googleのログインを確認できませんでした")
    user_id = USER_ID_PREFIX + sub
    token, expires = issue_session(user_id, secret, now=now)
    if on_login is not None:
        on_login(user_id, claims)
    result = {"session_token": token, "expires_at": expires, "user_id": user_id}
    picture = safe_picture_url(claims)
    if picture:
        result["picture"] = picture
    return result
