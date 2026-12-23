"""1周の走行を記録する（スマホアプリでの再生用）。

コース形状と車両の位置・向きをステップごとに記録する。動画は作らず、ブラウザで再生する。
"""

from __future__ import annotations

from ..environment.racing_env import RacingEnv
from ..simulator.track import Track
from .evaluate import PolicyFactory


def run_lap(policy_factory: PolicyFactory, track: Track, action_mode: str = "continuous", reaction: str = "none",
            offtrack_mode: str = "respawn", vehicle_params=None, time_limit_ratio: float | None = None) -> dict:
    """固定スタートで1周走らせる。完走しなくても、そこまでの軌跡を返す。

    既定は、コースアウトしたらその場で1回転して再開し、制限時間は長め（#82）。
    """
    from ..benchmark import TIME_LIMIT_RATIO

    env = RacingEnv(tracks=[track], randomize_start=False, action_mode=action_mode, reaction=reaction,
                     offtrack_mode=offtrack_mode, vehicle_params=vehicle_params,
                     time_limit_ratio=TIME_LIMIT_RATIO if time_limit_ratio is None else time_limit_ratio)
    obs, _ = env.reset(seed=0)
    act = policy_factory(env)
    term = trunc = False
    info: dict = {}
    while not (term or trunc):
        obs, _, term, trunc, info = env.step(act(obs))
    completed = bool(info["is_success"])
    lap = {
        "completed": completed,
        "lap_time": round(info["lap_time"], 2) if completed else None,
        "respawns": env._respawns,
        "dt": env.sub_dt,
        "frames": env._poses,
    }
    trace = getattr(act, "trace", None) or env.lookahead_trace  # 先読みを動的に変える制御は、先読み距離・曲率・速さを、1ステップごとに残す（#171）
    if trace:
        lap["trace"] = {"dt": env.dt, "lookahead": [t[0] for t in trace], "curvature": [t[1] for t in trace], "speed": [t[2] for t in trace]}
    return lap
