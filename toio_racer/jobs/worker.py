"""学習のコンテナの本体（#142）。ECS Fargateのタスクとして、``python -m toio_racer.jobs worker --training-id <ID>`` で動く。

流れ: ジョブ（DynamoDB）を読む → 学習する → モデルをS3へ置く → 固定コースと検証コースで計測する → 走行データをS3へ置く →
成績をジョブ（DynamoDB）へ書く。依頼の内容は、API（Lambda）が保存したジョブから読む（コンテナへ渡るのはジョブIDだけ）。

AWSのSDKは、使うときに読み込む。学習・計測・保存先は、差し込める（テストでは、学習を実行しない。#25）。
"""

from __future__ import annotations

import json
import os
import shutil
import signal
from abc import ABC, abstractmethod
from collections.abc import Callable
from pathlib import Path

from .. import benchmark
from .model import JobStatus, TrainingJob
from .runner import JobRequestError, SpotInterrupted, conditions_from_track_set, run_job, train_with_pipeline
from .store import JobStore

PROGRESS_SHARE = 0.95  # 進み具合の、学習の分。残りは、計測と保存（学習が終わっても、100%には、しない）


class ResultStorage(ABC):
    """モデルと走行データの置き場所。"""

    @abstractmethod
    def download_model(self, training_id: str, dest: Path) -> bool: ...

    @abstractmethod
    def upload_model(self, training_id: str, path: Path) -> str: ...

    @abstractmethod
    def upload_laps(self, training_id: str, payload: dict) -> None: ...


class S3ResultStorage(ResultStorage):
    """S3の置き場所。モデルは ``models/<id>/model.zip``、走行データは ``results/<id>/laps.json``（APIが読む場所）。"""

    def __init__(self, bucket: str, client=None):
        if not bucket:
            raise ValueError("バケット名が必要です")
        self.bucket = bucket
        if client is None:
            import boto3  # noqa: PLC0415

            client = boto3.client("s3")
        self.client = client

    def download_model(self, training_id: str, dest: Path) -> bool:
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            self.client.download_file(self.bucket, f"models/{training_id}/model.zip", str(dest))
        except Exception as e:  # noqa: BLE001 無い場合（404）だけ、Falseにする
            if getattr(e, "response", {}).get("Error", {}).get("Code") in ("404", "NoSuchKey"):
                return False
            raise
        return True

    def upload_model(self, training_id: str, path: Path) -> str:
        key = f"models/{training_id}/model.zip"
        self.client.upload_file(str(path), self.bucket, key)
        return f"s3://{self.bucket}/{key}"

    def upload_laps(self, training_id: str, payload: dict) -> None:
        self.client.put_object(Bucket=self.bucket, Key=f"results/{training_id}/laps.json", ContentType="application/json",
                               Body=json.dumps(payload, separators=(",", ":")).encode("utf-8"))


def measure_with_factory(policy_factory, job: TrainingJob) -> tuple[dict, dict]:
    """固定コース（現在の版）と、検証用のコースで計測する。戻り値は、``(成績, 走行データ)``。"""
    from ..learning import results  # noqa: PLC0415

    tc = job.training_config
    result, laps = results.measure_fixed(policy_factory, benchmark.VERSION, tc["action_mode"], tc["reaction"],
                                         courses=benchmark.load_learning_courses())
    conditions = conditions_from_track_set(job.track_set)
    validation = results.measure_validation(policy_factory, action_mode=tc["action_mode"], reaction=tc["reaction"],
                                            course_conditions=conditions.to_dict() if conditions else None)
    return {"fixed": result["summary"], "validation": validation, "version": benchmark.VERSION}, laps


def measure_model(model_path: Path, job: TrainingJob) -> tuple[dict, dict]:
    from stable_baselines3 import PPO  # noqa: PLC0415

    from ..learning.evaluate import model_factory  # noqa: PLC0415

    return measure_with_factory(model_factory(PPO.load(str(model_path), device="cpu")), job)


def run_worker(
    store: JobStore, storage: ResultStorage, training_id: str, work_dir: Path, *,
    train: Callable[..., dict] = train_with_pipeline,
    measure: Callable[[Path, TrainingJob], tuple[dict, dict]] = measure_model,
    interrupted: Callable[[], bool] = lambda: False,
) -> TrainingJob:
    """ジョブを1つ実行する。結果は、ジョブ（``store``）に書かれる。"""
    work_dir = Path(work_dir)

    def resolve_model(parent_id: str) -> str | None:
        dest = work_dir / "parent" / parent_id / "model.zip"
        return str(dest) if storage.download_model(parent_id, dest) else None

    def trainer(job: TrainingJob, *, on_progress=None, on_checkpoint=None) -> dict:
        def progress(done: int, total: int) -> None:
            if interrupted():  # Spotの中断（SIGTERM）。学習を止める
                raise SpotInterrupted("実行環境の中断（SIGTERM）")
            if on_progress:
                on_progress(int(done * PROGRESS_SHARE), total)

        meta = train(job, on_progress=progress, on_checkpoint=on_checkpoint, out_dir=str(work_dir / "models"),
                     resolve_model=resolve_model)
        if meta.get("stopped_by_time_limit"):
            return {"stopped_by_time_limit": True}
        model_path = Path(meta["model_uri"])
        uri = storage.upload_model(job.training_id, model_path)
        evaluation, laps = measure(model_path, job)
        storage.upload_laps(job.training_id, laps)
        evaluation.update(train_seconds=meta.get("train_seconds"), timesteps_done=meta.get("timesteps_done"), has_laps=True)
        return {"model_uri": uri, "stopped_by_time_limit": False, "validation": evaluation}

    job = run_job(store, training_id, trainer)
    if job.status == JobStatus.QUEUED:  # 中断。再実行する仕組みは、まだ無いので、終わりにして、利用者へ知らせる
        job.error = "実行環境が中断されました。もう一度、学習を始めてください"
        job.transition(JobStatus.FAILED)
        store.put(job)
    shutil.rmtree(work_dir, ignore_errors=True)
    return job


def main_worker(training_id: str, work_dir: str = "/tmp/work", env: dict | None = None) -> int:
    """コンテナの入口。環境変数 ``JOB_TABLE``・``MODEL_BUCKET`` から、保存先を決める。"""
    env = os.environ if env is None else env
    from .dynamo_store import DynamoJobStore  # noqa: PLC0415

    flag = {"stop": False}
    signal.signal(signal.SIGTERM, lambda *_: flag.update(stop=True))
    store = DynamoJobStore(env.get("JOB_TABLE", ""))
    storage = S3ResultStorage(env.get("MODEL_BUCKET", ""))
    try:
        job = run_worker(store, storage, training_id, Path(work_dir), interrupted=lambda: flag["stop"])
    except JobRequestError as e:
        print(f"エラー: {e}")
        return 2
    print(json.dumps({"training_id": job.training_id, "status": job.status.value, "actual_cost_estimate": job.actual_cost_estimate,
                      "error": job.error}, ensure_ascii=False))
    return 0 if job.status == JobStatus.COMPLETED else 1
