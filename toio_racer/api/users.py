"""利用者の記録（DynamoDBの ``UserTable``。#686）。アカウント名・メールアドレスを、期限なく残す。

1利用者 = 1項目。キーは ``user_id``（``google:<sub>``）。項目は、``name``・``email``・``first_login_at``・``last_login_at``・
``login_count``。削除は論理削除（``deleted_at``）。本人からの消去の依頼は、匿名化（``anonymized_at``。名前・メールを消す）。

使う操作は ``UpdateItem`` だけ。読み取りは、しない（APIのLambdaには、読む権限も付けない）。
写真は、保存しない（#273）。名前・メールは、APIの応答にも、ログ以外の出力にも、出さない。
AWSのSDK（boto3）は、使うときに読み込む（テストでは、偽のクライアントを渡す）。
"""

from __future__ import annotations

from collections.abc import Callable, Mapping

from toio_racer.api.usage_log import clean_text
from toio_racer.jobs.model import utcnow

WITHDRAWN_NAME = "退会した利用者"
UNKNOWN_NAME = "利用者"


def display_name(record: Mapping | None) -> str:
    """利用者の記録（属性名と値の辞書）から、履歴などに出す名前を決める。ニックネームは、#689 で足す。"""
    record = record or {}
    if record.get("anonymized_at"):
        return WITHDRAWN_NAME
    return record.get("name") or UNKNOWN_NAME


class UserStore:
    def __init__(self, table: str, client=None, now: Callable[[], str] = utcnow):
        if not table:
            raise ValueError("テーブル名が必要です")
        self.table, self.client, self.now = table, client, now

    def _client(self):
        if self.client is None:
            import boto3  # noqa: PLC0415
            from botocore.config import Config  # noqa: PLC0415

            # ログインを待たせない。応答が無くても、Lambdaの時間切れの前に、失敗にする
            self.client = boto3.client("dynamodb", config=Config(connect_timeout=2, read_timeout=2,
                                                                 retries={"max_attempts": 1}))
        return self.client

    def _update(self, user_id: str, expression: str, names: dict, values: dict, **extra) -> None:
        self._client().update_item(TableName=self.table, Key={"user_id": {"S": user_id}}, UpdateExpression=expression,
                                   ExpressionAttributeNames=names, ExpressionAttributeValues=values, **extra)

    def record_login(self, user_id: str, *, name=None, email=None) -> None:
        """ログインを記録する。項目が無ければ作る。削除の印・匿名化の印は、外す（再開）。

        名前・メールが空のときは、保存済みの値を、上書きしない。
        """
        sets = ["#first = if_not_exists(#first, :now)", "#last = :now"]
        names = {"#first": "first_login_at", "#last": "last_login_at", "#count": "login_count",
                 "#deleted": "deleted_at", "#anonymized": "anonymized_at"}
        values = {":now": {"S": self.now()}, ":one": {"N": "1"}}
        for attribute, value in (("name", name), ("email", email)):
            text = clean_text(value)
            if text:  # 属性名は、別名で渡す（name は、DynamoDBの予約語）
                sets.append(f"#{attribute} = :{attribute}")
                names[f"#{attribute}"] = attribute
                values[f":{attribute}"] = {"S": text}
        self._update(user_id, f"SET {', '.join(sets)} ADD #count :one REMOVE #deleted, #anonymized", names, values)

    def _mark(self, user_id: str, expression: str, names: dict) -> bool:
        """記録がある利用者だけを更新する（IDの打ち間違いで、空の項目を作らない）。無ければ ``False``。"""
        client = self._client()
        try:
            self._update(user_id, expression, {**names, "#id": "user_id"}, {":now": {"S": self.now()}},
                         ConditionExpression="attribute_exists(#id)")
        except client.exceptions.ConditionalCheckFailedException:
            return False
        return True

    def logical_delete(self, user_id: str) -> bool:
        """論理削除。``deleted_at`` を付ける。名前・メールは、残す。"""
        return self._mark(user_id, "SET #deleted = :now", {"#deleted": "deleted_at"})

    def anonymize(self, user_id: str) -> bool:
        """匿名化。名前・メールを消し、``anonymized_at`` を付ける。``user_id`` と学習の記録は、残る。"""
        return self._mark(user_id, "SET #anonymized = :now REMOVE #name, #email",
                          {"#anonymized": "anonymized_at", "#name": "name", "#email": "email"})
