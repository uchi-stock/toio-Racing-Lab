"""学習費用の概算と、予算チェック。

数値は仮置き。Phase 2でAWS上の実測と請求額に合わせて直す（#4）。
- 料金: Fargate（Linux/x86）の公開料金の概算。リージョンで変わるので、安全側の係数（``margin``）を掛ける
- 速さ: このリポジトリのベンチマーク（1 vCPU）。測っていない組み合わせは、同じ操作方式の最も遅い値を使う
"""

from __future__ import annotations

from dataclasses import dataclass

VCPU_HOUR = 0.04048  # [USD] 1 vCPU・1時間
GB_HOUR = 0.004445  # [USD] 1 GB・1時間
SPOT_FACTOR = 0.3  # Spotは、通常の約30%で計算する（実際の割引は変動する）
MARGIN = 1.3  # 料金・速さのばらつきを見込む安全係数
DEFAULT_BUDGET = 0.10  # [USD] 学習1回あたりの上限（学習コンピュートのみ）

# 1 vCPUでの学習の速さ [ステップ/秒]。(操作方式, 反応の速さ) → 値。docs/benchmark-phase1.md と同じ測定
STEPS_PER_SECOND = {
    ("continuous", "none"): 2190.0,  # 実測（実寸の物理・A4のコース、#47）: 20万ステップ91秒
    ("continuous", "fast"): 1800.0,  # 仮置き（未測定）
    ("continuous", "human"): 1200.0,  # 仮置き（実寸では未測定）
    ("discrete", "none"): 1030.0,  # 実測（同上）: 20万ステップ195秒
    ("discrete", "fast"): 1030.0,  # 仮置き（未測定。離散は1操作が長く、反応の影響が小さい想定）
    ("discrete", "human"): 1030.0,  # 仮置き（未測定）
    # 先読み方式（反応の遅れは、指定できない。jobs/runner.py）。lookahead_speed は、実測（難しいコース・4環境）: 20万ステップ254秒
    ("lookahead", "none"): 790.0,  # 仮置き（lookahead_speed と同じ。未測定）
    ("lookahead_speed", "none"): 788.0,
    ("lookahead_speed_residual", "none"): 600.0,  # 仮置き（規則の値を、毎ステップ計算する分、lookahead_speed より遅い想定。実測したら直す）
}
# 学習モード: ステップ数の目安（連続値・反応なしの場合）。上限は「Deep」
MODES = {"quick": 50_000, "standard": 200_000, "deep": 1_000_000}
MAX_TIMESTEPS = max(MODES.values())


@dataclass(frozen=True)
class Resources:
    vcpu: float = 1.0
    memory_gb: float = 2.0
    spot: bool = True


@dataclass(frozen=True)
class Estimate:
    seconds: float
    cost: float
    hourly: float
    steps_per_second: float

    def to_dict(self) -> dict:
        return {k: round(v, 6) for k, v in self.__dict__.items()}


def hourly_cost(res: Resources = Resources(), margin: float = MARGIN) -> float:
    """1時間あたりの費用 [USD]。"""
    base = res.vcpu * VCPU_HOUR + res.memory_gb * GB_HOUR
    return base * (SPOT_FACTOR if res.spot else 1.0) * margin


def steps_per_second(action_mode: str = "continuous", reaction: str = "none") -> float:
    try:
        return STEPS_PER_SECOND[(action_mode, reaction)]
    except KeyError:
        raise ValueError(f"未知の組み合わせです: action_mode={action_mode!r}, reaction={reaction!r}") from None


def estimate(timesteps: int, action_mode: str = "continuous", reaction: str = "none",
             res: Resources = Resources()) -> Estimate:
    """学習の実行時間と費用の概算（学習の評価の分は含めない）。"""
    if timesteps <= 0:
        raise ValueError("timesteps は1以上にしてください")
    sps = steps_per_second(action_mode, reaction)
    seconds = timesteps / sps
    hourly = hourly_cost(res)
    return Estimate(seconds=seconds, cost=seconds / 3600.0 * hourly, hourly=hourly, steps_per_second=sps)


def max_seconds_for_budget(budget: float, res: Resources = Resources()) -> float:
    """予算の範囲で動かせる、実行時間の上限 [秒]。"""
    return budget / hourly_cost(res) * 3600.0


def actual_cost(seconds: float, res: Resources = Resources()) -> float:
    """実際に動いた時間からの費用の概算 [USD]。"""
    return seconds / 3600.0 * hourly_cost(res)


def check_budget(est: Estimate, budget: float = DEFAULT_BUDGET) -> tuple[bool, str]:
    """予算内か。予算を超える可能性があるときは、理由を付けて拒否する。"""
    if est.cost > budget:
        return False, (
            f"概算費用 ${est.cost:.4f}（約{est.seconds / 60:.0f}分）が、予算 ${budget:g} を超えるため、開始しません。"
            "学習量（ステップ数）を減らしてください"
        )
    return True, ""
