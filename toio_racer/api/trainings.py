"""学習の依頼API（#141）の中身。AWSに依存しない。

保存先（``JobStore``）・起動（``launcher``）・走行データの読み出し（``read_laps``）は、外から渡す。
費用の予算（1回）は ``toio_racer.jobs`` が、1日の回数の上限（利用者ごと・全体）は、ここで、サーバー側で数える。
1日の区切りは、日本時間。
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone

from toio_racer.api.explanation import ExplanationLimits, ExplanationUnavailable, Explainer, build_prompt
from toio_racer.environment.reward import RewardConfig
from toio_racer.jobs import cost
from toio_racer.jobs.model import JobStatus, TrainingJob, utcnow
from toio_racer.jobs.runner import (
    ACTION_MODES, COURSES, HYPERPARAMETERS, REACTIONS, REWARD_RANGES, JobRequestError, submit_job, validate_request,
)
from toio_racer.jobs.store import JobNotFound, JobStore

JST = timezone(timedelta(hours=9))
BODY_KEYS = frozenset({"training_config", "reward_config", "track_set", "parent_model_id"})
LIST_LIMIT = 50  # 一覧に出す件数（新しい順）

Reply = tuple[int, dict]


@dataclass(frozen=True)
class Limits:
    per_user_daily: int = 50  # 利用者ごとの、1日の学習の回数
    global_daily: int = 100  # 全体の、1日の学習の回数（誰でもログインできるため、費用の上限として）


def jst_date(utc_iso: str) -> str:
    dt = datetime.strptime(utc_iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return dt.astimezone(JST).date().isoformat()


def counts_as_run(job: TrainingJob) -> bool:
    """1日の回数に数えるか。予算で断った依頼と、起動できなかった依頼は、数えない（学習していない）。"""
    return job.started_at is not None or job.status not in (JobStatus.BUDGET_EXCEEDED, JobStatus.FAILED)


def public(job: TrainingJob) -> dict:
    """利用者に返す項目。保存先のパス（S3など）と、利用者のIDは、返さない。"""
    return {
        "training_id": job.training_id, "status": job.status.value, "progress": job.progress,
        "created_at": job.created_at, "started_at": job.started_at, "completed_at": job.completed_at,
        "training_config": job.training_config, "reward_config": job.reward_config, "track_set": job.track_set,
        "parent_model_id": job.parent_model_id, "estimated_cost": job.estimated_cost,
        "actual_cost_estimate": job.actual_cost_estimate, "budget": job.budget,
        "evaluation_result": job.evaluation_result, "error": job.error,
    }


class TrainingService:
    def __init__(self, store: JobStore, launcher, *, limits: Limits = Limits(), budget: float = cost.DEFAULT_BUDGET,
                 now: Callable[[], str] = utcnow, read_laps: Callable[[str], dict | None] | None = None,
                 explainer: Explainer | None = None, explanation_limits: ExplanationLimits = ExplanationLimits()):
        self.store, self.launcher, self.limits, self.budget, self.now, self.read_laps = store, launcher, limits, budget, now, read_laps
        self.explainer, self.explanation_limits = explainer, explanation_limits  # 解説（#168）。無ければ「準備中」

    # ---- 回数 ----
    def _used_today(self, user_id: str) -> tuple[int, int]:
        today = jst_date(self.now())
        jobs = [j for j in self.store.list() if counts_as_run(j) and jst_date(j.created_at) == today]
        return sum(1 for j in jobs if j.user_id == user_id), len(jobs)

    def _limits_info(self, used_user: int, used_all: int) -> dict:
        remaining = max(0, min(self.limits.per_user_daily - used_user, self.limits.global_daily - used_all))
        return {"per_user_daily": self.limits.per_user_daily, "used_today": used_user, "remaining_today": remaining}

    # ---- 画面の初期値 ----
    def options(self, user_id: str) -> Reply:
        used_user, used_all = self._used_today(user_id)
        return 200, {
            "modes": cost.MODES, "max_timesteps": cost.MAX_TIMESTEPS, "budget": self.budget,
            "action_modes": list(ACTION_MODES), "reactions": list(REACTIONS), "hyperparameters": list(HYPERPARAMETERS),
            "courses": list(COURSES),
            # 報酬の初期値と範囲は、サーバー側の定義（environment.reward / jobs.runner）が正（#581）。
            # 画面だけが新しい項目を知っていると、古いLambdaが依頼を断る。配布物の変更で
            # デプロイが起動するよう、aws-deploy の paths 側でも配布物を覆う（pending patch）。
            "reward_defaults": asdict(RewardConfig()),
            "reward_ranges": {key: list(span) for key, span in REWARD_RANGES.items()},
            "limits": self._limits_info(used_user, used_all),
        }

    def estimate(self, body: dict) -> Reply:
        try:
            tc, _, _ = validate_request(body.get("training_config"), body.get("reward_config"), body.get("track_set"))
        except JobRequestError as e:
            return 400, {"error": str(e)}
        est = cost.estimate(tc["timesteps"], tc["action_mode"], tc["reaction"])
        ok, reason = cost.check_budget(est, self.budget)
        return 200, {"estimated_cost": round(est.cost, 6), "seconds": round(est.seconds, 1), "budget": self.budget,
                     "allowed": ok, "reason": reason}

    # ---- 依頼 ----
    def create(self, user_id: str, body: dict) -> Reply:
        if self.launcher is None:  # 学習の実行基盤（コンテナ）が、まだ無いとき。依頼を保存もしない
            return 503, {"error": "学習は、まだ始められません（準備中です）"}
        unknown = set(body) - BODY_KEYS
        if unknown:
            return 400, {"error": f"未知の項目です: {', '.join(sorted(unknown))}"}
        used_user, used_all = self._used_today(user_id)
        info = self._limits_info(used_user, used_all)
        if used_user >= self.limits.per_user_daily:
            return 429, {"error": f"今日の学習の上限（{self.limits.per_user_daily}回）に達しました。日本時間の0時に戻ります", "limits": info}
        if used_all >= self.limits.global_daily:
            return 429, {"error": "今日の、全体の学習の上限に達しました。日本時間の0時に戻ります。しばらくしてからお試しください", "limits": info}
        parent = body.get("parent_model_id")
        if parent:
            try:
                p = self.store.get(str(parent))
            except JobNotFound:
                p = None
            if p is None or p.user_id != user_id or p.status != JobStatus.COMPLETED:
                return 400, {"error": "続きから学習するモデルが見つかりません"}
            # 続きの学習は、操作の種類（選択式・なめらか）が同じモデルだけ。違うと、モデルを読み込めず、学習が失敗する（#178）
            try:
                tc, _, _ = validate_request(body.get("training_config"), body.get("reward_config"), body.get("track_set"))
            except JobRequestError as e:
                return 400, {"error": str(e)}
            if p.training_config.get("action_mode", "continuous") != tc["action_mode"]:
                return 400, {"error": "続きから学習するモデルとは、操作のしかた（実機と同じ・なめらか）を同じにしてください"}
        try:
            job = submit_job(self.store, user_id=user_id, training_config=body.get("training_config") or {},
                             reward_config=body.get("reward_config"), track_set=body.get("track_set"),
                             parent_model_id=str(parent) if parent else None, budget=self.budget, now=self.now)
        except JobRequestError as e:
            return 400, {"error": str(e)}
        if job.status == JobStatus.BUDGET_EXCEEDED:
            return 422, {"error": job.error, "estimated_cost": job.estimated_cost, "budget": job.budget}
        try:
            self.launcher.start(job)
        except Exception as e:  # noqa: BLE001 起動の失敗は、全て、利用者へは同じ案内にする（詳細は、ログへ）
            print(f"学習の起動に失敗: {job.training_id} {type(e).__name__}: {e}")
            job.error = "学習を始められませんでした。しばらくしてから、もう一度お試しください"
            job.transition(JobStatus.FAILED)
            self.store.put(job)
            return 503, {"error": job.error}
        return 202, {"training": public(job), "limits": self._limits_info(used_user + 1, used_all + 1)}

    # ---- 参照（自分のものだけ） ----
    def list(self, user_id: str) -> Reply:
        jobs = sorted(self.store.list(user_id=user_id), key=lambda j: j.created_at, reverse=True)[:LIST_LIMIT]
        used_user, used_all = self._used_today(user_id)
        return 200, {"trainings": [public(j) for j in jobs], "limits": self._limits_info(used_user, used_all)}

    def _own(self, user_id: str, training_id: str) -> TrainingJob | None:
        try:
            job = self.store.get(training_id)
        except JobNotFound:
            return None
        return job if job.user_id == user_id else None  # 他人のものは、無いのと同じ扱い（存在を知らせない）

    def get(self, user_id: str, training_id: str) -> Reply:
        job = self._own(user_id, training_id)
        return (200, {"training": public(job)}) if job else (404, {"error": "見つかりません"})

    def laps(self, user_id: str, training_id: str) -> Reply:
        job = self._own(user_id, training_id)
        if job is None:
            return 404, {"error": "見つかりません"}
        data = self.read_laps(training_id) if self.read_laps and job.status == JobStatus.COMPLETED else None
        return (200, data) if data else (404, {"error": "走行データが、まだありません"})


    # ---- 解説（#168。ボタンを押したときだけ作り、保存して再利用する） ----
    def _explanation_used_today(self, user_id: str) -> tuple[int, int]:
        today = jst_date(self.now())
        made = []
        for job in self.store.list():
            if not job.explanation_created_at:
                continue
            try:
                if jst_date(job.explanation_created_at) == today:
                    made.append(job)
            except ValueError:
                continue  # 壊れた時刻は数えない（上限の判定を止めない）
        return sum(1 for j in made if j.user_id == user_id), len(made)

    def _explanation_limits_info(self, used_user: int, used_all: int) -> dict:
        lim = self.explanation_limits
        remaining = max(0, min(lim.per_user_daily - used_user, lim.global_daily - used_all))
        return {"per_user_daily": lim.per_user_daily, "global_daily": lim.global_daily,
                "used_today": used_user, "remaining_today": remaining}

    def _comparisons(self, job: TrainingJob) -> tuple[TrainingJob | None, list[TrainingJob]]:
        """比べる材料。続きの元の学習（自分の完了済み）と、同じコースの過去の自分の完了済み（新しい順・最大3件）。"""
        parent = self._own(job.user_id, job.parent_model_id) if job.parent_model_id else None
        if parent is not None and parent.status != JobStatus.COMPLETED:
            parent = None
        difficulty = (job.track_set or {}).get("difficulty")
        past = [j for j in self.store.list(user_id=job.user_id)
                if j.training_id != job.training_id and j.status == JobStatus.COMPLETED
                and (parent is None or j.training_id != parent.training_id)
                and (difficulty is None or (j.track_set or {}).get("difficulty") == difficulty)]
        past.sort(key=lambda j: j.created_at, reverse=True)
        return parent, past[:3]

    def explain(self, user_id: str, training_id: str) -> Reply:
        job = self._own(user_id, training_id)
        if job is None:
            return 404, {"error": "見つかりません"}
        if job.status != JobStatus.COMPLETED:
            return 409, {"error": "解説は、完了した学習だけ作れます"}
        used_user, used_all = self._explanation_used_today(user_id)
        info = self._explanation_limits_info(used_user, used_all)
        if job.explanation_text:  # 保存済みは、LLMを呼ばず、回数にも数えない
            return 200, {"explanation": {"text": job.explanation_text, "created_at": job.explanation_created_at,
                                         "cached": True}, "limits": info}
        if self.explainer is None:
            return 503, {"error": "解説は、まだ準備中です", "limits": info}
        lim = self.explanation_limits
        if used_user >= lim.per_user_daily:
            return 429, {"error": f"今日の解説の上限（{lim.per_user_daily}回）に達しました。日本時間の0時に戻ります", "limits": info}
        if used_all >= lim.global_daily:
            return 429, {"error": "今日の、全体の解説の上限に達しました。日本時間の0時に戻ります。しばらくしてからお試しください", "limits": info}
        parent, past = self._comparisons(job)
        try:
            text = self.explainer(build_prompt(job, parent, past)).strip()
        except ExplanationUnavailable:
            return 503, {"error": "解説は、まだ準備中です", "limits": info}
        except Exception as e:  # noqa: BLE001 失敗の詳細は利用者へ出さない。保存しないので、回数にも数えない
            print(f"解説の作成に失敗: {job.training_id} {type(e).__name__}: {e}")
            return 503, {"error": "解説を作れませんでした。しばらくしてから、もう一度お試しください", "limits": info}
        if not text:
            return 503, {"error": "解説を作れませんでした。しばらくしてから、もう一度お試しください", "limits": info}
        job.explanation_text = text[:4000]
        job.explanation_created_at = self.now()
        self.store.put(job)
        return 200, {"explanation": {"text": job.explanation_text, "created_at": job.explanation_created_at,
                                     "cached": False},
                     "limits": self._explanation_limits_info(used_user + 1, used_all + 1)}
