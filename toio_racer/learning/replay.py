"""最速周回の軌跡を書き出す（スマホアプリでの再生用）。

``python -m toio_racer.learning.replay --model models/x/model.zip --out app/data/best_lap.json``

学習済みモデルとPure Pursuitそれぞれについて、複数コースの中で走行時間が最短の周回を選び、
コース形状とステップごとの位置・向きをJSONに保存する。動画は作らず、ブラウザで再生する。
"""

from __future__ import annotations

import argparse
import json

from ..environment.racing_env import RacingEnv
from .evaluate import SPLITS, PolicyFactory, model_factory, pure_pursuit_factory


def run_lap(policy_factory: PolicyFactory, seed: int) -> dict | None:
    """1コースを固定スタートで走らせる。完走しなければNone。"""
    env = RacingEnv(seeds=[seed], randomize_start=False)
    obs, _ = env.reset(seed=seed)
    act = policy_factory(env)
    v = env.vehicle
    frames = [[round(v.x, 2), round(v.y, 2), round(v.theta, 3)]]
    term = trunc = False
    info: dict = {}
    while not (term or trunc):
        obs, _, term, trunc, info = env.step(act(obs))
        frames.append([round(v.x, 2), round(v.y, 2), round(v.theta, 3)])
    if not info["is_success"]:
        return None
    t = env.track
    return {
        "seed": seed,
        "lap_time": round(info["lap_time"], 2),
        "track": {
            "track_id": t.track_id,
            "width": t.width,
            "closed": t.closed,
            "centerline": [[round(x, 1), round(y, 1)] for x, y in t.points],
        },
        "frames": frames,
    }


def best_lap(policy_factory: PolicyFactory, seeds, label: str) -> dict | None:
    best = None
    for sd in seeds:
        lap = run_lap(policy_factory, sd)
        if lap and (best is None or lap["lap_time"] < best["lap_time"]):
            best = lap
    if best is not None:
        best = {"label": label, **best}
    return best


def export(path: str, seeds, model=None) -> dict:
    laps = []
    if model is not None:
        laps.append(best_lap(model_factory(model), seeds, "PPO（AI）"))
    laps.append(best_lap(pure_pursuit_factory, seeds, "Pure Pursuit"))
    data = {"version": 1, "dt": RacingEnv().dt, "laps": [lap for lap in laps if lap]}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    return data


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--split", choices=SPLITS, default="validation")
    p.add_argument("--n", type=int, default=50, help="走らせるコース数")
    p.add_argument("--model", help="学習済みモデル(zip)。省略時はPure Pursuitのみ")
    p.add_argument("--out", default="app/data/best_lap.json")
    args = p.parse_args(argv)
    model = None
    if args.model:
        from stable_baselines3 import PPO

        model = PPO.load(args.model, device="cpu")
    data = export(args.out, list(SPLITS[args.split])[: args.n], model)
    for lap in data["laps"]:
        print(f"{lap['label']}: {lap['lap_time']}秒 (seed={lap['seed']})")


if __name__ == "__main__":
    main()
