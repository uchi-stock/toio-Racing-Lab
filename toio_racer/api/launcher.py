"""学習のコンテナの起動（ECS Fargate）と、結果（走行データ）の読み出し（S3）。AWSのSDKは、使うときに読み込む（テストでは偽のクライアントを渡す）。"""

from __future__ import annotations

import json

from toio_racer.jobs.model import TrainingJob


class LaunchError(RuntimeError):
    pass


class EcsLauncher:
    """学習のタスクを、Fargate Spotで起動する。コンテナへは、ジョブIDだけを渡す（依頼の内容は、DynamoDBから読む）。"""

    def __init__(self, cluster: str, task_definition: str, subnets: list[str], security_groups: list[str],
                 container: str = "train", client=None):
        if not (cluster and task_definition and subnets):
            raise ValueError("クラスター・タスク定義・サブネットが必要です")
        self.cluster, self.task_definition, self.container = cluster, task_definition, container
        self.subnets, self.security_groups = list(subnets), list(security_groups)
        if client is None:
            import boto3  # noqa: PLC0415

            client = boto3.client("ecs")
        self.client = client

    def start(self, job: TrainingJob) -> str:
        res = self.client.run_task(
            cluster=self.cluster,
            taskDefinition=self.task_definition,
            count=1,
            capacityProviderStrategy=[{"capacityProvider": "FARGATE_SPOT", "weight": 1}],
            networkConfiguration={"awsvpcConfiguration": {
                "subnets": self.subnets, "securityGroups": self.security_groups, "assignPublicIp": "ENABLED"}},
            overrides={"containerOverrides": [{"name": self.container, "command": ["worker", "--training-id", job.training_id]}]},
        )
        failures = res.get("failures") or []
        tasks = res.get("tasks") or []
        if failures or not tasks:
            reasons = ", ".join(str(f.get("reason", "不明")) for f in failures) or "タスクが作られませんでした"
            raise LaunchError(reasons)
        return tasks[0]["taskArn"]


class S3LapsReader:
    """学習の結果の走行データ（``results/<id>/laps.json``）を読む。無ければ ``None``。"""

    def __init__(self, bucket: str, client=None):
        self.bucket = bucket
        if client is None:
            import boto3  # noqa: PLC0415

            client = boto3.client("s3")
        self.client = client

    def __call__(self, training_id: str) -> dict | None:
        try:
            res = self.client.get_object(Bucket=self.bucket, Key=f"results/{training_id}/laps.json")
        except self.client.exceptions.NoSuchKey:
            return None
        return json.loads(res["Body"].read())
