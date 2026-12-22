"""セッションの署名鍵の保存（#55）。

デプロイ用のAWSユーザーには、Secrets Managerの権限が無いため、専用の小さなDynamoDBテーブルに置く。
Lambdaが、初回に、ランダムな鍵を1回だけ作る（条件つきの書き込み。同時に作られても、1つに決まる）。
鍵は、そのテーブルを読めるLambdaだけが使える。リポジトリ・ログ・環境変数には、出さない。
"""

from __future__ import annotations

import secrets
from collections.abc import Callable

ITEM_KEY = "session-secret"


def get_or_create_secret(table: str, client=None, new_secret: Callable[[], str] = lambda: secrets.token_hex(32)) -> str:
    """署名鍵を返す。無ければ、ランダムに作って保存する（先に作られていたら、そちらを使う）。"""
    if client is None:
        import boto3  # noqa: PLC0415  Lambdaには、標準で入っている

        client = boto3.client("dynamodb")
    key = {"pk": {"S": ITEM_KEY}}

    def read() -> str | None:
        item = client.get_item(TableName=table, Key=key, ConsistentRead=True).get("Item")
        return item["value"]["S"] if item else None

    found = read()
    if found:
        return found
    candidate = new_secret()
    try:
        client.put_item(TableName=table, Item={**key, "value": {"S": candidate}}, ConditionExpression="attribute_not_exists(pk)")
        return candidate
    except client.exceptions.ConditionalCheckFailedException:
        found = read()  # 同時に、別の起動が作った
        if not found:
            raise
        return found
