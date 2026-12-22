"""Lambdaの入口。関数URL（ペイロード2.0。HTTP APIと同じ形）のイベントを受け、ルーティングする。

ここは、AWSのSDKに依存しない（テストできる）。環境変数から、設定を読む:
- ``GOOGLE_CLIENT_ID``: GoogleのクライアントID（公開の値）
- ``SESSION_SECRET_TABLE``: セッショントークンの署名鍵（秘密）を入れた、DynamoDBのテーブル名。起動時に1回だけ読む（無ければ、作る）。
  鍵の値を、Lambdaの環境変数（コンソールで見える場所）には、置かない
- ``SESSION_SECRET``: 署名鍵を直接渡す（テスト・ローカル用。テーブル名があれば、テーブルを使う）
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Callable
from dataclasses import dataclass

from toio_racer.api.auth import AuthError, exchange_google_token, google_verifier, verify_session
from toio_racer.api.secret_store import get_or_create_secret


@dataclass
class Config:
    session_secret: str
    verify_google: Callable[[str], dict]


def config_from_env(env: dict | None = None, fetch_secret: Callable[[str], str] = get_or_create_secret) -> Config:
    env = os.environ if env is None else env
    table = env.get("SESSION_SECRET_TABLE", "")
    secret = fetch_secret(table) if table else env.get("SESSION_SECRET", "")
    return Config(session_secret=secret, verify_google=google_verifier(env.get("GOOGLE_CLIENT_ID", "")))


def _response(status: int, body: dict) -> dict:
    return {"statusCode": status, "headers": {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"},
            "body": json.dumps(body, ensure_ascii=False)}


def _bearer(event: dict) -> str:
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    value = headers.get("authorization", "")
    return value[7:].strip() if value[:7].lower() == "bearer " else ""


def authenticate(event: dict, config: Config) -> dict:
    """リクエストの利用者を返す（``{"user_id": ...}``）。失敗は ``AuthError``。ほかのAPIは、これを使う。"""
    claims = verify_session(_bearer(event), config.session_secret)
    return {"user_id": claims["sub"]}


def normalize_path(path: str) -> str:
    """二重のスラッシュと、末尾のスラッシュを、取り除く（関数URLは、末尾が ``/`` で終わるため、``//me`` のように繋がることがある）。"""
    return "/" + "/".join(part for part in re.split(r"/+", path) if part)


def handle(event: dict, config: Config) -> dict:
    http = (event.get("requestContext") or {}).get("http") or {}
    method = str(http.get("method") or event.get("httpMethod") or "").upper()
    path = normalize_path(str(event.get("rawPath") or http.get("path") or ""))
    try:
        if method == "POST" and path == "/auth/session":
            return _response(200, exchange_google_token(_bearer(event), config.verify_google, config.session_secret))
        if method == "GET" and path == "/me":
            return _response(200, authenticate(event, config))
        return _response(404, {"error": "見つかりません"})
    except AuthError as e:
        return _response(401, {"error": str(e)})


_CONFIG: Config | None = None


def lambda_handler(event, context):  # noqa: ARG001
    global _CONFIG  # noqa: PLW0603  起動ごとに、1回だけ読む（DynamoDBへの問い合わせを減らす）
    if _CONFIG is None:
        _CONFIG = config_from_env()
    return handle(event, _CONFIG)
