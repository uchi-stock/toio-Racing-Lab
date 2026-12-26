"""ジョブの受付（検証・予算）と実行（状態の更新・時間上限・チェックポイント）。

学習そのものは ``trainer`` として差し込む。テストでは学習を実行せず、偽のtrainerで流れを確かめる（#25）。
"""

from __future__ import annotations

import time
import uuid
from pathlib import Path
from typing import Callable

from ..environment.reward import RewardConfig
from ..simulator.generator import CourseConditions
from . import cost
from .model import JobStatus, TrainingJob
from .store import JobStore

ACTION_MODES = ("continuous", "discrete", "lookahead", "lookahead_speed", "lookahead_speed_residual")
# 先読み方式（AIが先読み距離、または先読み距離と目標速度を決める。#171・#287）。反応の遅れ（人間らしさ）は、まだ対応していない
LOOKAHEAD_MODES = ("lookahead", "lookahead_speed", "lookahead_speed_residual")
REACTIONS = ("none", "fast", "human")
# 学習画面で選べるコース（#338。画面の COURSE_CHOICES の id と同じ。tests/test_course_choices.py で一致を確認）。track_set の difficulty に入れる
# 以前の選択肢（easy・standard など）の依頼も、これまでどおり受け付ける
COURSES = ("normal", "hard", "expert")
HYPERPARAMETERS = ("learning_rate", "batch_size", "n_steps", "gamma", "ent_coef")
# 画面で変えられる報酬の重みの範囲（最小, 最大）。画面のスライダー（frontend/src/lib/training.ts の REWARD_FIELDS）と同じ（#170。tests/test_reward_ranges.py で一致を確認）
# 範囲の外（極端な値）は、学習が壊れるため、サーバー側でも断る。ここに無い項目（コースアウトの減点など）は、画面から変えられない
REWARD_RANGES = {
    "progress": (0.0, 3.0), "speed": (0.0, 1.0), "lateral": (0.0, 2.0), "heading": (0.0, 1.0), "smoothness": (0.0, 1.0),
    "time_cost": (0.0, 1.0), "idle_turn": (0.0, 1.0), "edge_proximity": (0.0, 1.0), "inner_proximity": (0.0, 1.0),
    "racing_line": (0.0, 1.0), "edge_start": (0.3, 0.95),
}
MAX_ATTEMPTS = 3  # Spotの中断などで、再実行する回数の上限
PROGRESS_STEP = 0.05  # 進捗は、5%進むごとに保存する


class JobRequestError(ValueError):
    """依頼の内容が不正なとき。"""


FAILURE_MESSAGE = "学習に失敗しました。しばらくしてから、もう一度お試しください"  # 利用者へ出す文。詳細は、ログ（CloudWatch）へ


class SpotInterrupted(RuntimeError):
    """Spotの中断など、チェックポイントから再実行できる中断。"""


def validate_request(training_config: dict, reward_config: dict | None, track_set: dict | None) -> tuple[dict, dict, dict]:
    """依頼を検証して、既定値を補った形で返す。不正なら ``JobRequestError``。"""
    tc = dict(training_config or {})
    mode = tc.pop("mode", None)
    if mode is not None:
        if mode not in cost.MODES:
            raise JobRequestError(f"学習モードは {', '.join(cost.MODES)} のどれかを指定してください: {mode!r}")
        tc.setdefault("timesteps", cost.MODES[mode])
    timesteps = tc.get("timesteps")
    if not isinstance(timesteps, int) or isinstance(timesteps, bool) or not 1000 <= timesteps <= cost.MAX_TIMESTEPS:
        raise JobRequestError(f"timesteps は1,000〜{cost.MAX_TIMESTEPS:,}の整数で指定してください: {timesteps!r}")
    tc.setdefault("action_mode", "continuous")
    tc.setdefault("reaction", "none")
    if tc["action_mode"] not in ACTION_MODES:
        raise JobRequestError(f"action_mode は {', '.join(ACTION_MODES)} のどれかです: {tc['action_mode']!r}")
    if tc["reaction"] not in REACTIONS:
        raise JobRequestError(f"reaction は {', '.join(REACTIONS)} のどれかです: {tc['reaction']!r}")
    if tc["action_mode"] in LOOKAHEAD_MODES and tc["reaction"] != "none":
        raise JobRequestError(f"先読み方式（{tc['action_mode']}）では、反応の遅れ（reaction）は、指定できません（none のみ）: {tc['reaction']!r}")
    tc.setdefault("seed", 0)
    unknown = set(tc) - {"timesteps", "action_mode", "reaction", "seed", *HYPERPARAMETERS}
    if unknown:
        raise JobRequestError(f"未知の学習設定です: {', '.join(sorted(unknown))}")
    rc = dict(reward_config or {})
    try:
        RewardConfig(**rc)
    except TypeError as e:
        raise JobRequestError(f"報酬の設定が不正です: {e}") from None
    for key, value in rc.items():
        if key not in REWARD_RANGES:
            continue
        lo, hi = REWARD_RANGES[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not lo <= value <= hi:  # NaN・無限大も、ここで断る
            raise JobRequestError(f"報酬の重み {key} は、{lo:g}〜{hi:g}の数で指定してください: {value!r}")
    ts = dict(track_set or {})
    unknown = set(ts) - {"difficulty", "shape", "width", "size", "complexity", "aspect", "fit_a4", "min_radius_ratio"}
    if unknown:
        raise JobRequestError(f"未知のコース条件です: {', '.join(sorted(unknown))}")
    try:
        conditions_from_track_set(ts)
    except (ValueError, TypeError, IndexError, KeyError) as e:  # 範囲の形が違う（数・文字列など）ときも、理由つきで断る
        raise JobRequestError(f"コース条件が不正です: {e}") from None
    return tc, rc, ts


def conditions_from_track_set(track_set: dict) -> CourseConditions | None:
    """``track_set`` からコース条件を作る。空なら ``None``（既定の生成）。"""
    if not track_set:
        return None
    base = CourseConditions.preset(track_set["difficulty"]) if "difficulty" in track_set else CourseConditions()
    scalar = ("shape", "fit_a4", "min_radius_ratio")  # 範囲ではなく、1つの値（文字列・真偽・数）
    items = [f"{k}={str(v).lower() if isinstance(v, bool) else v}" if k in scalar else f"{k}={v[0]}-{v[1]}"
             for k, v in track_set.items() if k != "difficulty"]
    return CourseConditions.parse(items, base)


def submit_job(
    store: JobStore,
    *,
    user_id: str,
    training_config: dict,
    reward_config: dict | None = None,
    track_set: dict | None = None,
    parent_model_id: str | None = None,
    budget: float = cost.DEFAULT_BUDGET,
    resources: cost.Resources = cost.Resources(),
    new_id: Callable[[], str] = lambda: uuid.uuid4().hex[:12],
    now: Callable[[], str] | None = None,
) -> TrainingJob:
    """依頼を受け付ける。予算を超える可能性があるときは、開始させず ``BUDGET_EXCEEDED`` で記録する。

    ``now`` は、作成時刻の時計。依頼API（``TrainingService``）は、1日の回数を数える時計と同じものを渡す（ずれると、数え間違える）。
    """
    if not user_id:
        raise JobRequestError("user_id が必要です")
    tc, rc, ts = validate_request(training_config, reward_config, track_set)
    est = cost.estimate(tc["timesteps"], tc["action_mode"], tc["reaction"], resources)
    job = TrainingJob(
        training_id=new_id(), user_id=user_id, reward_config=rc, training_config=tc, track_set=ts,
        parent_model_id=parent_model_id, estimated_cost=round(est.cost, 6), budget=budget,
        max_seconds=round(min(cost.max_seconds_for_budget(budget, resources), est.seconds * 2.0), 1),
        **({"created_at": now()} if now else {}),
    )
    ok, reason = cost.check_budget(est, budget)
    if not ok:
        job.transition(JobStatus.BUDGET_EXCEEDED)
        job.error = reason
    store.put(job)
    return job


def run_job(
    store: JobStore,
    training_id: str,
    trainer: Callable[..., dict],
    *,
    resources: cost.Resources = cost.Resources(),
    clock: Callable[[], float] = time.monotonic,
) -> TrainingJob:
    """``QUEUED`` のジョブを実行する。

    ``trainer(job, on_progress=, on_checkpoint=)`` は、学習して ``{"model_uri", "stopped_by_time_limit", "validation", ...}`` を返す。
    ``SpotInterrupted`` は、再実行の待ち（``QUEUED``）に戻す。それ以外の例外は ``FAILED``。
    """
    job = store.get(training_id)
    if job.status != JobStatus.QUEUED:
        raise JobRequestError(f"{job.status.value} のジョブは実行できません（QUEUED のみ）")
    job.transition(JobStatus.RUNNING)
    job.attempts += 1
    job.started_at = job.started_at or _now()
    store.put(job)
    t0, last_saved = clock(), -1.0

    def on_progress(done: int, total: int) -> None:
        nonlocal last_saved
        p = min(1.0, done / total) if total else 0.0
        if p - last_saved >= PROGRESS_STEP and job.status == JobStatus.RUNNING:
            job.progress, last_saved = round(p, 3), p
            store.put(job)

    def on_checkpoint(path: str, done: int) -> None:
        job.transition(JobStatus.CHECKPOINTING)
        job.checkpoint_uri = str(path)
        store.put(job)
        job.transition(JobStatus.RUNNING)
        store.put(job)

    try:
        result = trainer(job, on_progress=on_progress, on_checkpoint=on_checkpoint)
    except SpotInterrupted as e:
        job.actual_cost_estimate += cost.actual_cost(clock() - t0, resources)
        if job.attempts >= MAX_ATTEMPTS:
            job.error = f"中断が{MAX_ATTEMPTS}回続いたため、終了します: {e}"
            job.transition(JobStatus.FAILED)
        else:
            job.transition(JobStatus.QUEUED)  # 次の実行は、チェックポイントから再開する
        store.put(job)
        return job
    except Exception as e:  # noqa: BLE001 学習の失敗は、全て記録して終える
        job.actual_cost_estimate += cost.actual_cost(clock() - t0, resources)
        # 例外の文面は、ファイルのパスやS3のバケット名など、内部の情報を含みうる。利用者へは、案内だけを出し、詳細はログへ残す。
        # 入力の誤り（元のモデルが無いなど）は、利用者が直せるので、理由をそのまま出す
        print(f"学習の失敗: {training_id} {type(e).__name__}: {e}")
        job.error = str(e) if isinstance(e, JobRequestError) else FAILURE_MESSAGE
        job.transition(JobStatus.FAILED)
        store.put(job)
        return job
    job.actual_cost_estimate = round(job.actual_cost_estimate + cost.actual_cost(clock() - t0, resources), 6)
    if result.get("stopped_by_time_limit"):
        job.error = f"実行時間の上限（{job.max_seconds:.0f}秒）に達したため、途中で止めました。チェックポイントは残っています"
        job.model_uri = result.get("model_uri")
        job.transition(JobStatus.BUDGET_EXCEEDED)
        store.put(job)
        return job
    job.transition(JobStatus.EVALUATING)
    store.put(job)
    job.model_uri = result.get("model_uri")
    job.evaluation_result = result.get("validation")
    job.progress = 1.0
    job.transition(JobStatus.COMPLETED)
    store.put(job)
    return job


def cancel_job(store: JobStore, training_id: str) -> TrainingJob:
    job = store.get(training_id)
    job.transition(JobStatus.CANCELLED)
    store.put(job)
    return job


def _now() -> str:
    from .model import utcnow

    return utcnow()


def train_with_pipeline(job: TrainingJob, *, on_progress=None, on_checkpoint=None, out_dir: str = "models",
                        resolve_model: Callable[[str], str | None] | None = None) -> dict:
    """実際にPPO学習を行うtrainer。クラウドのコンテナ（Fargate）と、ローカルの両方で使う。"""
    from ..learning.train import train

    tc = job.training_config
    resume = job.checkpoint_uri if job.checkpoint_uri and Path(job.checkpoint_uri).exists() else None
    if resume is None and job.parent_model_id:
        resume = resolve_model(job.parent_model_id) if resolve_model else None
        if resume is None:
            raise JobRequestError(f"元のモデルが見つかりません: {job.parent_model_id}")
    hp = {k: tc[k] for k in HYPERPARAMETERS if k in tc}
    try:
        meta = train(
            timesteps=tc["timesteps"], name=job.training_id, out_dir=out_dir, seed=tc["seed"],
            reward_config=RewardConfig(**job.reward_config), action_mode=tc["action_mode"], reaction=tc["reaction"],
            conditions=conditions_from_track_set(job.track_set), resume_from=resume, max_seconds=job.max_seconds,
            checkpoint_every=max(tc["timesteps"] // 10, 1000), on_progress=on_progress, on_checkpoint=on_checkpoint, **hp,
        )
    except ValueError as e:
        if "spaces do not match" in str(e):  # 続きのモデルと、操作の種類が違う（#178）。依頼の側で防ぐが、古い依頼のために、理由つきで断る
            raise JobRequestError("続きから学習するモデルとは、操作のしかた（実機と同じ・なめらか）を同じにしてください") from None
        raise
    meta["model_uri"] = str(Path(out_dir) / job.training_id / "model.zip")
    return meta
