"""Lambdaの入口。API Gateway（HTTP API・ペイロード2.0）のイベントを受け、ルーティングする。

ここは、AWSのSDKに依存しない（テストできる）。環境変数から、設定を読む:
- ``GOOGLE_CLIENT_ID``: GoogleのクライアントID（公開の値）
- ``SESSION_SECRET``: セッショントークンの署名鍵（秘密。Secrets Managerなどから渡す）
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from dataclasses import dataclass

from toio_racer.api.auth import AuthError, exchange_google_token, google_verifier, verify_session


@dataclass
class Config:
    session_secret: str
    verify_google: Callable[[str], dict]


def config_from_env(env: dict | None = None) -> Config:
    env = os.environ if env is None else env
    return Config(session_secret=env.get("SESSION_SECRET", ""),
                  verify_google=google_verifier(env.get("GOOGLE_CLIENT_ID", "")))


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


def handle(event: dict, config: Config) -> dict:
    http = (event.get("requestContext") or {}).get("http") or {}
    method = str(http.get("method") or event.get("httpMethod") or "").upper()
    path = str(event.get("rawPath") or http.get("path") or "")
    try:
        if method == "POST" and path == "/auth/session":
            return _response(200, exchange_google_token(_bearer(event), config.verify_google, config.session_secret))
        if method == "GET" and path == "/me":
            return _response(200, authenticate(event, config))
        return _response(404, {"error": "見つかりません"})
    except AuthError as e:
        return _response(401, {"error": str(e)})


def lambda_handler(event, context):  # noqa: ARG001
    return handle(event, config_from_env())
