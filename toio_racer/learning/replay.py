"""1周の走行を記録する（スマホアプリでの再生用）。

コース形状と車両の位置・向きをステップごとに記録する。動画は作らず、ブラウザで再生する。
"""

from __future__ import annotations

from ..environment.racing_env import RacingEnv
from ..simulator.track import Track
from .evaluate import PolicyFactory


def run_lap(policy_factory: PolicyFactory, track: Track, action_mode: str = "continuous", reaction: str = "none",
            offtrack_mode: str = "gameover", vehicle_params=None) -> dict:
    """固定スタートで1周走らせる。完走しなくても、そこまでの軌跡を返す。"""
    env = RacingEnv(tracks=[track], randomize_start=False, action_mode=action_mode, reaction=reaction,
                     offtrack_mode=offtrack_mode, vehicle_params=vehicle_params)
    obs, _ = env.reset(seed=0)
    act = policy_factory(env)
    term = trunc = False
    info: dict = {}
    while not (term or trunc):
        obs, _, term, trunc, info = env.step(act(obs))
    completed = bool(info["is_success"])
    return {
        "completed": completed,
        "lap_time": round(info["lap_time"], 2) if completed else None,
        "respawns": env._respawns,
        "dt": env.sub_dt,
        "frames": env._poses,
    }
