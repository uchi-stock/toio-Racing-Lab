"""ジョブの保存先。

``JobStore`` が窓口。ローカルではJSONファイル（``LocalJobStore``）、クラウドではDynamoDBの実装に差し替える。
"""

from __future__ import annotations

import json
import os
import tempfile
from abc import ABC, abstractmethod
from pathlib import Path

from .model import JobStatus, TrainingJob


class JobNotFound(KeyError):
    pass


class JobStore(ABC):
    @abstractmethod
    def put(self, job: TrainingJob) -> None: ...

    @abstractmethod
    def get(self, training_id: str) -> TrainingJob: ...

    @abstractmethod
    def list(self, *, user_id: str | None = None, status: JobStatus | None = None) -> list[TrainingJob]: ...


class LocalJobStore(JobStore):
    def __init__(self, root: str | Path):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, training_id: str) -> Path:
        if not training_id or "/" in training_id or ".." in training_id:
            raise ValueError(f"不正なジョブIDです: {training_id!r}")
        return self.root / f"{training_id}.json"

    def put(self, job: TrainingJob) -> None:
        path = self._path(job.training_id)
        fd, tmp = tempfile.mkstemp(dir=self.root, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(job.to_dict(), f, ensure_ascii=False, indent=1)
        os.replace(tmp, path)  # 途中までの書き込みを、読まれないようにする

    def get(self, training_id: str) -> TrainingJob:
        path = self._path(training_id)
        if not path.exists():
            raise JobNotFound(training_id)
        return TrainingJob.from_dict(json.loads(path.read_text(encoding="utf-8")))

    def list(self, *, user_id: str | None = None, status: JobStatus | None = None) -> list[TrainingJob]:
        jobs = [TrainingJob.from_dict(json.loads(p.read_text(encoding="utf-8"))) for p in sorted(self.root.glob("*.json"))]
        return [j for j in jobs if (user_id is None or j.user_id == user_id) and (status is None or j.status == JobStatus(status))]
