"""ジョブの保存先（DynamoDB）。``JobStore`` の、クラウドの実装（#141）。

ジョブ全体を、JSONの文字列（``data``）として1項目に入れる。検索に使う項目（``user_id``・``created_at``・``status``）だけ、別の属性にする
（数値の型変換や、空の値の扱いを避けるため）。利用者ごとの一覧は、索引 ``by-user``（``user_id`` + ``created_at``）で引く。
AWSのSDK（boto3）は、使うときに読み込む（テストでは、偽のクライアントを渡す）。
"""

from __future__ import annotations

import json

from .model import JobStatus, TrainingJob
from .store import JobNotFound, JobStore

USER_INDEX = "by-user"


class DynamoJobStore(JobStore):
    def __init__(self, table: str, client=None):
        if not table:
            raise ValueError("テーブル名が必要です")
        self.table = table
        if client is None:
            import boto3  # noqa: PLC0415

            client = boto3.client("dynamodb")
        self.client = client

    def put(self, job: TrainingJob) -> None:
        self.client.put_item(TableName=self.table, Item={
            "training_id": {"S": job.training_id},
            "user_id": {"S": job.user_id},
            "created_at": {"S": job.created_at},
            "status": {"S": job.status.value},
            "data": {"S": json.dumps(job.to_dict(), ensure_ascii=False)},
        })

    def get(self, training_id: str) -> TrainingJob:
        if not training_id:
            raise JobNotFound(training_id)
        res = self.client.get_item(TableName=self.table, Key={"training_id": {"S": training_id}}, ConsistentRead=True)
        item = res.get("Item")
        if not item:
            raise JobNotFound(training_id)
        return _job(item)

    def list(self, *, user_id: str | None = None, status: JobStatus | None = None) -> list[TrainingJob]:
        items: list[dict] = []
        token = None
        while True:
            if user_id is not None:
                args = {"TableName": self.table, "IndexName": USER_INDEX, "KeyConditionExpression": "user_id = :u",
                        "ExpressionAttributeValues": {":u": {"S": user_id}}, "ScanIndexForward": False}
                if token:
                    args["ExclusiveStartKey"] = token
                res = self.client.query(**args)
            else:
                res = self.client.scan(TableName=self.table, **({"ExclusiveStartKey": token} if token else {}))
            items += res.get("Items", [])
            token = res.get("LastEvaluatedKey")
            if not token:
                break
        jobs = [_job(i) for i in items]
        return [j for j in jobs if status is None or j.status == JobStatus(status)]


def _job(item: dict) -> TrainingJob:
    return TrainingJob.from_dict(json.loads(item["data"]["S"]))
