"""報酬関数。

``R = w_p * Δs - w_e * e^2 - w_h * α^2 - w_a * (Δu)^2 (+ w_v * speed)``

各項は正規化した値で計算する。重みはユーザーがカスタマイズできる。
コースアウトは ``off_track_penalty`` で置き換え、ゴール到達には ``finish_bonus`` を加える。
スピンして再開する場合は、停止した時間（1秒あたり ``respawn_time_loss``）を減点する（時間のロス）。
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class RewardConfig:
    progress: float = 1.0  # w_p: 前進（最大速度で進んだ場合に1ステップ=1.0）
    speed: float = 0.1  # w_v: 前進速度（最大速度で1.0）
    lateral: float = 0.5  # w_e: 中心線からの偏差（コース端で1.0）
    heading: float = 0.2  # w_h: 進行方向の誤差（180度で1.0）
    smoothness: float = 0.1  # w_a: 操作の変化量
    off_track_penalty: float = -100.0
    finish_bonus: float = 100.0
    # コースアウトから再開するときの、1秒あたりの減点（#88）。再開は、停止時間がタイムに足されるため、時間のロスで損をする。
    # 既定は、再開1回（2秒）で -20（従来の「off_track_penalty の20%」と同じ値）
    respawn_time_loss: float = 10.0

    def to_dict(self) -> dict:
        return asdict(self)


def step_reward(
    cfg: RewardConfig,
    *,
    progress: float,
    speed: float,
    lateral: float,
    heading: float,
    action_delta: float,
    off_track: bool,
    finished: bool,
) -> float:
    """1ステップの報酬。引数は全て正規化済みの値。"""
    if off_track:
        return cfg.off_track_penalty
    r = (
        cfg.progress * progress
        + cfg.speed * speed
        - cfg.lateral * lateral**2
        - cfg.heading * heading**2
        - cfg.smoothness * action_delta**2
    )
    if finished:
        r += cfg.finish_bonus
    return r
