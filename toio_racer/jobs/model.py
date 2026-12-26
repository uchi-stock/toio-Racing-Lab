"""学習ジョブの状態と、状態遷移のルール。"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from enum import Enum


class JobStatus(str, Enum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    CHECKPOINTING = "CHECKPOINTING"
    EVALUATING = "EVALUATING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    BUDGET_EXCEEDED = "BUDGET_EXCEEDED"


S = JobStatus
TERMINAL = frozenset({S.COMPLETED, S.FAILED, S.CANCELLED, S.BUDGET_EXCEEDED})
# 許可する遷移。RUNNING → QUEUED は、Spotの中断などで、チェックポイントから再実行するとき
TRANSITIONS: dict[JobStatus, frozenset[JobStatus]] = {
    S.QUEUED: frozenset({S.RUNNING, S.CANCELLED, S.BUDGET_EXCEEDED, S.FAILED}),  # FAILED: 起動できなかったとき（#141）
    S.RUNNING: frozenset({S.CHECKPOINTING, S.EVALUATING, S.QUEUED, S.FAILED, S.CANCELLED, S.BUDGET_EXCEEDED}),
    S.CHECKPOINTING: frozenset({S.RUNNING, S.FAILED, S.CANCELLED}),
    S.EVALUATING: frozenset({S.COMPLETED, S.FAILED, S.CANCELLED}),
    S.COMPLETED: frozenset(),
    S.FAILED: frozenset(),
    S.CANCELLED: frozenset(),
    S.BUDGET_EXCEEDED: frozenset(),
}


class InvalidTransition(ValueError):
    pass


def utcnow() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@dataclass
class TrainingJob:
    """学習ジョブ。DynamoDBの1項目に対応する（``to_dict`` がそのまま項目になる）。"""

    training_id: str
    user_id: str
    reward_config: dict
    training_config: dict
    track_set: dict
    parent_model_id: str | None = None
    status: JobStatus = JobStatus.QUEUED
    progress: float = 0.0  # 0.0〜1.0
    created_at: str = field(default_factory=utcnow)
    started_at: str | None = None
    completed_at: str | None = None
    estimated_cost: float = 0.0  # 開始前の概算 [USD]
    actual_cost_estimate: float = 0.0  # 実行時間からの概算 [USD]
    budget: float = 0.10
    max_seconds: float = 0.0  # 実行時間の上限（予算から求める）
    attempts: int = 0  # 実行を始めた回数（Spotの中断で、再実行すると増える）
    checkpoint_uri: str | None = None  # クラウドではS3のURI、ローカルではファイルのパス
    model_uri: str | None = None
    evaluation_result: dict | None = None
    error: str | None = None
    explanation_text: str | None = None  # LLMの解説（#168）。保存して再利用し、同じ学習で何度も呼ばない
    explanation_created_at: str | None = None  # 解説を作った時刻（1日の回数の上限を数える）

    def to_dict(self) -> dict:
        d = asdict(self)
        d["status"] = self.status.value
        return d

    @classmethod
    def from_dict(cls, d: dict) -> "TrainingJob":
        d = dict(d)
        d["status"] = JobStatus(d["status"])
        # 知らない項目は落とす（新しい版が書いた項目を、古い版でも読めるように。項目が無い古い保存も、既定値で読める）
        known = cls.__dataclass_fields__.keys()
        return cls(**{k: v for k, v in d.items() if k in known})

    def transition(self, new: JobStatus) -> None:
        new = JobStatus(new)
        if new not in TRANSITIONS[self.status]:
            raise InvalidTransition(f"{self.status.value} から {new.value} へは遷移できません")
        self.status = new
        if new in TERMINAL:
            self.completed_at = utcnow()
