"""ジョブのDynamoDB保存先と、ECSの起動・S3の読み出し（#141）のテスト。AWSには接続しない（偽のクライアントを渡す）。"""

import io
import json

import pytest

from toio_racer.api.launcher import EcsLauncher, LaunchError, S3LapsReader
from toio_racer.jobs.dynamo_store import DynamoJobStore
from toio_racer.jobs.model import JobStatus, TrainingJob
from toio_racer.jobs.store import JobNotFound


class FakeDynamo:
    """DynamoDBの、必要な操作だけの偽物。ページ分け（LastEvaluatedKey）も再現する。"""

    PAGE = 2

    def __init__(self):
        self.items, self.calls = {}, []

    def put_item(self, TableName, Item):
        self.items[Item["training_id"]["S"]] = Item

    def get_item(self, TableName, Key, ConsistentRead=False):
        self.calls.append(("get", ConsistentRead))
        item = self.items.get(Key["training_id"]["S"])
        return {"Item": item} if item else {}

    def _page(self, rows, start):
        rows = sorted(rows, key=lambda i: i["created_at"]["S"])
        i = int(start["i"]["S"]) if start else 0
        out = {"Items": rows[i:i + self.PAGE]}
        if i + self.PAGE < len(rows):
            out["LastEvaluatedKey"] = {"i": {"S": str(i + self.PAGE)}}
        return out

    def query(self, TableName, IndexName, KeyConditionExpression, ExpressionAttributeValues, ScanIndexForward, ExclusiveStartKey=None):
        assert IndexName == "by-user" and ":u" in ExpressionAttributeValues
        user = ExpressionAttributeValues[":u"]["S"]
        self.calls.append(("query", user))
        return self._page([i for i in self.items.values() if i["user_id"]["S"] == user], ExclusiveStartKey)

    def scan(self, TableName, ExclusiveStartKey=None):
        self.calls.append(("scan",))
        return self._page(list(self.items.values()), ExclusiveStartKey)


def _job(i, user="google:1"):
    return TrainingJob(training_id=f"t{i}", user_id=user, reward_config={}, training_config={"timesteps": 1000}, track_set={},
                       created_at=f"2026-12-22T0{i}:00:00Z")


def test_roundtrip_keeps_every_field_including_japanese_and_none():
    store = DynamoJobStore("jobs", FakeDynamo())
    job = _job(1)
    job.error = "実行時間の上限に達しました"
    job.evaluation_result = {"total": 12.5, "courses": {"oval": 4.8}}
    job.transition(JobStatus.BUDGET_EXCEEDED)
    store.put(job)
    back = store.get("t1")
    assert back == job and back.parent_model_id is None
    assert store.client.items["t1"]["status"]["S"] == "BUDGET_EXCEEDED"  # 検索用の属性


def test_get_is_strongly_consistent_and_missing_raises():
    store = DynamoJobStore("jobs", FakeDynamo())
    with pytest.raises(JobNotFound):
        store.get("nothing")
    with pytest.raises(JobNotFound):
        store.get("")
    assert store.client.calls[0] == ("get", True)


def test_list_by_user_uses_the_index_and_follows_pages_and_filters_status():
    store = DynamoJobStore("jobs", FakeDynamo())
    for i in range(1, 6):
        store.put(_job(i, "google:1" if i != 3 else "google:2"))
    assert [j.training_id for j in store.list(user_id="google:1")] == ["t1", "t2", "t4", "t5"]  # 3ページ分を、たどる
    assert ("query", "google:1") in store.client.calls
    done = _job(6)
    done.transition(JobStatus.RUNNING); done.transition(JobStatus.EVALUATING); done.transition(JobStatus.COMPLETED)
    store.put(done)
    assert [j.training_id for j in store.list(user_id="google:1", status=JobStatus.COMPLETED)] == ["t6"]
    assert len(store.list()) == 6 and ("scan",) in store.client.calls  # 全体は、全件


def test_table_name_is_required():
    with pytest.raises(ValueError):
        DynamoJobStore("", FakeDynamo())


class FakeEcs:
    def __init__(self, failures=None, tasks=None):
        self.args, self.failures, self.tasks = None, failures or [], [{"taskArn": "arn:task"}] if tasks is None else tasks

    def run_task(self, **kw):
        self.args = kw
        return {"failures": self.failures, "tasks": self.tasks}


def _launcher(ecs):
    return EcsLauncher("cluster", "family", ["subnet-a", "subnet-b"], ["sg-1"], client=ecs)


def test_launcher_starts_a_spot_task_with_only_the_job_id():
    ecs = FakeEcs()
    assert _launcher(ecs).start(_job(1)) == "arn:task"
    a = ecs.args
    assert a["cluster"] == "cluster" and a["taskDefinition"] == "family" and a["count"] == 1
    assert a["capacityProviderStrategy"] == [{"capacityProvider": "FARGATE_SPOT", "weight": 1}]  # Spot優先
    vpc = a["networkConfiguration"]["awsvpcConfiguration"]
    assert vpc["subnets"] == ["subnet-a", "subnet-b"] and vpc["securityGroups"] == ["sg-1"] and vpc["assignPublicIp"] == "ENABLED"
    assert a["overrides"]["containerOverrides"] == [{"name": "train", "command": ["worker", "--training-id", "t1"]}]
    assert "reward" not in json.dumps(a)  # 依頼の内容（報酬など）は、渡さない。コンテナが、テーブルから読む


def test_launcher_raises_when_ecs_reports_failures_or_no_tasks():
    with pytest.raises(LaunchError, match="CAPACITY"):
        _launcher(FakeEcs(failures=[{"reason": "CAPACITY"}])).start(_job(1))
    with pytest.raises(LaunchError):
        _launcher(FakeEcs(tasks=[])).start(_job(1))
    with pytest.raises(ValueError):
        EcsLauncher("", "family", ["s"], [])


class FakeS3:
    class exceptions:  # noqa: N801
        class NoSuchKey(Exception):
            pass

    def __init__(self, objects):
        self.objects = objects

    def get_object(self, Bucket, Key):
        if Key not in self.objects:
            raise self.exceptions.NoSuchKey()
        return {"Body": io.BytesIO(self.objects[Key])}


def test_laps_reader_reads_the_result_object_or_none():
    s3 = FakeS3({"results/t1/laps.json": json.dumps({"dt": 0.2, "laps": {}}).encode()})
    read = S3LapsReader("bucket", client=s3)
    assert read("t1") == {"dt": 0.2, "laps": {}} and read("t2") is None
