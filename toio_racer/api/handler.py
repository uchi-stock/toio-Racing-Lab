"""Lambdaの入口。関数URL（ペイロード2.0。HTTP APIと同じ形）のイベントを受け、ルーティングする。

ここは、AWSのSDKに依存しない（テストできる）。環境変数から、設定を読む:
- ``GOOGLE_CLIENT_ID``: GoogleのクライアントID（公開の値）
- ``SESSION_SECRET_TABLE``: セッショントークンの署名鍵（秘密）を入れた、DynamoDBのテーブル名。起動時に1回だけ読む（無ければ、作る）。
  鍵の値を、Lambdaの環境変数（コンソールで見える場所）には、置かない
- ``SESSION_SECRET``: 署名鍵を直接渡す（テスト・ローカル用。テーブル名があれば、テーブルを使う）
- 学習の依頼API（#141）: ``JOB_TABLE``（ジョブのテーブル）・``CLUSTER_NAME``・``TASK_FAMILY``・``SUBNET_IDS``・``SECURITY_GROUP_IDS``
  （カンマ区切り）・``MODEL_BUCKET``（結果のバケット）・``DAILY_LIMIT_PER_USER``・``DAILY_LIMIT_ALL``。``JOB_TABLE`` が無ければ、学習のAPIは使えない。
  ``TRAINING_START=on`` のときだけ、学習のコンテナを起動する（学習の実行基盤ができるまでは、オフ。#142）
- ``USER_TABLE``: 利用者の記録（名前・メール）のテーブル名（#686）。無ければ、テーブルへは残さない
- 解説（#168）: ``EXPLANATION_MODEL_ID``（Amazon BedrockのモデルID。空なら解説は「準備中」）・
  ``EXPLANATION_DAILY_LIMIT_PER_USER``（既定10）・``EXPLANATION_DAILY_LIMIT_ALL``（既定50）。新しいAPI鍵は使わない
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
from collections.abc import Callable
from dataclasses import dataclass

from toio_racer.api.auth import AuthError, exchange_google_token, google_verifier, verify_session
from toio_racer.api.usage_log import UsageLog, log_usage
from toio_racer.api.secret_store import get_or_create_secret
from toio_racer.api.explanation import BedrockExplainer, ExplanationLimits
from toio_racer.api.trainings import Limits, TrainingService
from toio_racer.api.users import UserStore


@dataclass
class Config:
    session_secret: str
    verify_google: Callable[[str], dict]
    trainings: TrainingService | None = None
    usage_log: UsageLog = log_usage  # 利用記録（#273）。テストでは、差し替える
    users: UserStore | None = None  # 利用者の記録（#686）


def _trainings_from_env(env) -> TrainingService | None:
    table = env.get("JOB_TABLE", "")
    if not table:
        return None
    from toio_racer.api.launcher import EcsLauncher, S3LapsReader  # noqa: PLC0415
    from toio_racer.jobs.dynamo_store import DynamoJobStore  # noqa: PLC0415

    split = lambda v: [x.strip() for x in v.split(",") if x.strip()]  # noqa: E731
    launcher = None
    if env.get("TRAINING_START", "off") == "on":
        launcher = EcsLauncher(env.get("CLUSTER_NAME", ""), env.get("TASK_FAMILY", ""), split(env.get("SUBNET_IDS", "")),
                               split(env.get("SECURITY_GROUP_IDS", "")))
    limits = Limits(per_user_daily=int(env.get("DAILY_LIMIT_PER_USER", "50")), global_daily=int(env.get("DAILY_LIMIT_ALL", "100")))
    bucket = env.get("MODEL_BUCKET", "")
    model_id = env.get("EXPLANATION_MODEL_ID", "").strip()
    explanation_limits = ExplanationLimits(
        per_user_daily=int(env.get("EXPLANATION_DAILY_LIMIT_PER_USER", "10")),
        global_daily=int(env.get("EXPLANATION_DAILY_LIMIT_ALL", "50")))
    return TrainingService(DynamoJobStore(table), launcher, limits=limits,
                           read_laps=S3LapsReader(bucket) if bucket else None,
                           explainer=BedrockExplainer(model_id) if model_id else None,
                           explanation_limits=explanation_limits)


def config_from_env(env: dict | None = None, fetch_secret: Callable[[str], str] = get_or_create_secret) -> Config:
    env = os.environ if env is None else env
    table = env.get("SESSION_SECRET_TABLE", "")
    secret = fetch_secret(table) if table else env.get("SESSION_SECRET", "")
    user_table = env.get("USER_TABLE", "")
    return Config(session_secret=secret, verify_google=google_verifier(env.get("GOOGLE_CLIENT_ID", "")),
                  trainings=_trainings_from_env(env), users=UserStore(user_table) if user_table else None)


def _response(status: int, body: dict) -> dict:
    return {"statusCode": status, "headers": {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"},
            "body": json.dumps(body, ensure_ascii=False)}


def _bearer(event: dict) -> str:
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    value = headers.get("authorization", "")
    return value[7:].strip() if value[:7].lower() == "bearer " else ""


def _login_recorder(config: Config):
    """ログインのたびに、識別子・アカウント名・メールアドレスを、利用記録（#273）と ``UserTable``（#686）へ残す。"""
    def record(user_id: str, claims: dict) -> None:
        config.usage_log("login", user_id, name=claims.get("name"), email=claims.get("email"))
        if config.users is None:
            return
        try:
            config.users.record_login(user_id, name=claims.get("name"), email=claims.get("email"))
        except Exception as e:  # noqa: BLE001 書けなくても、ログインは成功させる。例外の文は、値を含みうるので、出さない
            config.usage_log("user_record_failed", user_id, error=type(e).__name__)
    return record


def authenticate(event: dict, config: Config) -> dict:
    """リクエストの利用者を返す（``{"user_id": ...}``）。失敗は ``AuthError``。ほかのAPIは、これを使う。"""
    claims = verify_session(_bearer(event), config.session_secret)
    return {"user_id": claims["sub"]}


def normalize_path(path: str) -> str:
    """二重のスラッシュと、末尾のスラッシュを、取り除く（関数URLは、末尾が ``/`` で終わるため、``//me`` のように繋がることがある）。"""
    return "/" + "/".join(part for part in re.split(r"/+", path) if part)


def _json_body(event: dict) -> dict:
    """リクエストの本文（JSON）。空なら ``{}``。オブジェクトでなければ ``ValueError``。"""
    raw = event.get("body") or ""
    if event.get("isBase64Encoded") and raw:
        raw = base64.b64decode(raw).decode("utf-8")
    if not raw.strip():
        return {}
    body = json.loads(raw)
    if not isinstance(body, dict):
        raise ValueError("本文は、JSONのオブジェクトにしてください")
    return body


def _trainings(method: str, path: str, event: dict, config: Config) -> dict | None:
    """学習のAPI（``/trainings`` 以下）。該当しなければ ``None``。ログインが要る（無ければ ``AuthError``）。"""
    parts = path.strip("/").split("/")
    if parts[0] != "trainings":
        return None
    user_id = authenticate(event, config)["user_id"]
    svc = config.trainings
    if svc is None:
        return _response(503, {"error": "学習のAPIは、まだ使えません"})
    try:
        if parts[1:] == [] and method == "GET":
            return _response(*svc.list(user_id))
        if parts[1:] == [] and method == "POST":
            reply = svc.create(user_id, _json_body(event))
            config.usage_log("training_create", user_id, status=str(reply[0]))  # 誰が依頼したか（user_idだけ。名前・メールは、ログインの記録から引く）
            return _response(*reply)
        if parts[1:] == ["options"] and method == "GET":
            return _response(*svc.options(user_id))
        if parts[1:] == ["estimate"] and method == "POST":
            return _response(*svc.estimate(_json_body(event)))
        if len(parts) == 2 and method == "GET":
            return _response(*svc.get(user_id, parts[1]))
        if len(parts) == 3 and parts[2] == "laps" and method == "GET":
            return _response(*svc.laps(user_id, parts[1]))
        if len(parts) == 3 and parts[2] == "explanation" and method == "POST":
            reply = svc.explain(user_id, parts[1])
            config.usage_log("explanation_create", user_id, status=str(reply[0]))  # 誰が押したか（user_idだけ）
            return _response(*reply)
    except ValueError:  # JSONが不正（json.JSONDecodeError も、ValueError）
        return _response(400, {"error": "リクエストの内容（JSON）が正しくありません"})
    return None


def handle(event: dict, config: Config) -> dict:
    http = (event.get("requestContext") or {}).get("http") or {}
    method = str(http.get("method") or event.get("httpMethod") or "").upper()
    path = normalize_path(str(event.get("rawPath") or http.get("path") or ""))
    try:
        if method == "POST" and path == "/auth/session":
            return _response(200, exchange_google_token(
                _bearer(event), config.verify_google, config.session_secret, on_login=_login_recorder(config)))
        if method == "GET" and path == "/me":
            return _response(200, authenticate(event, config))
        reply = _trainings(method, path, event, config)
        if reply is not None:
            return reply
        return _response(404, {"error": "見つかりません"})
    except AuthError as e:
        return _response(401, {"error": str(e)})


_CONFIG: Config | None = None
_CONFIG_LOADED_AT = 0.0


def refresh_seconds(env: dict | None = None) -> float:
    """設定（署名の鍵など）を読み直す間隔［秒］。0（既定）なら、起動ごとに1回だけ読む（本番）。
    確認専用の系統は、確認のたびに鍵を差し替える（#54）ため、短い間隔を指定する。"""
    env = os.environ if env is None else env
    try:
        return max(0.0, float(env.get("CONFIG_REFRESH_SECONDS", "0")))
    except ValueError:
        return 0.0


def lambda_handler(event, context):  # noqa: ARG001
    global _CONFIG, _CONFIG_LOADED_AT  # noqa: PLW0603  起動ごとに、1回だけ読む（DynamoDBへの問い合わせを減らす）
    ttl = refresh_seconds()
    if _CONFIG is None or (ttl > 0 and time.time() - _CONFIG_LOADED_AT >= ttl):
        _CONFIG = config_from_env()
        _CONFIG_LOADED_AT = time.time()
    return handle(event, _CONFIG)
