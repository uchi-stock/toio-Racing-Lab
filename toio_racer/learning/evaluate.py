"""評価。完走率・走行時間・偏差・コースアウト回数などを計測する。

``python -m toio_racer.learning.evaluate --split test --n 50 [--model models/x/model.zip]``
"""

from __future__ import annotations

import argparse
import json
from typing import Callable

import numpy as np

from ..controller.pure_pursuit import AdaptivePurePursuit, DiscretePurePursuit, PurePursuit
from ..environment.racing_env import RacingEnv
from ..simulator.generator import TEST_SEEDS, TRAIN_SEEDS, VALIDATION_SEEDS

SPLITS = {"train": TRAIN_SEEDS, "validation": VALIDATION_SEEDS, "test": TEST_SEEDS}

# policy_factory(env) -> act(obs) -> action
PolicyFactory = Callable[[RacingEnv], Callable[[np.ndarray], np.ndarray]]


NARROW_ROAD = 24.0  # これより狭い道（v5の富士・教習所）では、連続値のPure Pursuitの先読みを短く、曲がりでの減速を弱くする
NARROW_PP = {"lookahead_min": 8.0, "speed_ratio": 0.7, "curve_slowdown": 5.0}


def _pp_kwargs(env: RacingEnv) -> dict:
    return dict(NARROW_PP) if env.track.width < NARROW_ROAD else {}


def pure_pursuit_factory(env: RacingEnv):
    """環境の操作モードに合わせたPure Pursuit。lookahead モードでは、規則で先読みを決める版（B）を、その行動の形で返す。"""
    if env.lookahead:
        return rule_lookahead_factory(env)
    if env.discrete:
        pp = DiscretePurePursuit(env.track, env.vehicle.params, env.action_set)

        def act(_obs):
            v = env.vehicle
            return pp.action_index(v.x, v.y, v.theta, v.speed)

        return act
    pp = PurePursuit(env.track, env.vehicle.params, **_pp_kwargs(env))

    def act(_obs):
        v = env.vehicle
        return pp.action(v.x, v.y, v.theta, v.speed)

    return act


# 先読みを動的に変えるPure Pursuitの設定（#171）。広い道・狭い道で、固定版と同じ土台（先読みの下限・速さ・曲がりでの減速）に、
# 先読みの上限と、前方の曲がりへの反応、目標速度（#171 Phase 3）を足す。値は、固定コースの合計タイムが最も短かった組み合わせ（docs/adaptive-pure-pursuit.md に、試した範囲と結果）
# 目標速度: 最高速度まで上げ（speed_ratio=1.0）、いまの曲率での減速は弱く（curve_slowdown=5。固定版は40）、20ユニット先のカーブの手前から減速する
ADAPTIVE_WIDE = {"lookahead_max": 40.0, "curve_gain": 1.0, "bend_window": 60.0, "speed_ratio": 1.0, "curve_slowdown": 5.0, "brake_window": 20.0}
# 細い道（富士・教習所）は、旋回の限界（#184）があるので、v6までより強く減速し、先のカーブの手前の減速（brake_window）は、使わない。
# v7の固定コースで探索し（curve_slowdown 10〜30・brake_window 0〜40）、コースアウト0で最速・検証の細い道も速い組み合わせを選んだ（docs/adaptive-pure-pursuit.md）
ADAPTIVE_NARROW = {"lookahead_max": 40.0, "curve_gain": 0.5, "bend_window": 20.0, "speed_ratio": 1.0, "curve_slowdown": 15.0, "brake_window": 0.0}


def adaptive_kwargs(env: RacingEnv) -> dict:
    base = _pp_kwargs(env)
    return {**base, **(ADAPTIVE_NARROW if env.track.width < NARROW_ROAD else ADAPTIVE_WIDE)}


def adaptive_pure_pursuit_factory(env: RacingEnv):
    """先読み距離を動的に変えるPure Pursuit（連続値の操作だけ）。走行ごとの先読み距離と曲率は、``act.trace`` に残る。"""
    if env.discrete:
        raise ValueError("先読みを動的に変えるPure Pursuitは、連続値の操作だけに対応しています（選択式は、PurePursuitの丸めでは回れないため）")
    pp = AdaptivePurePursuit(env.track, env.vehicle.params, **adaptive_kwargs(env))

    def act(_obs):
        v = env.vehicle
        return pp.action(v.x, v.y, v.theta, v.speed)

    act.trace = pp.trace  # type: ignore[attr-defined]
    return act


def rule_lookahead_factory(env: RacingEnv):
    """lookahead モードで、PPOの代わりに、規則（速さと前方の曲がり）で先読みを決める方策（B。#171 Phase 2の比較対象）。"""
    pp = AdaptivePurePursuit(env.track, env.vehicle.params, **adaptive_kwargs(env))

    def act(_obs):
        v = env.vehicle
        ld = pp.rule_lookahead(v.x, v.y, v.speed)
        if not env.speed_control:
            return np.array([env.action_for_lookahead(ld)], dtype=np.float32)
        # lookahead_speed: 目標速度も、規則（Phase 3a）で決めて、同じ行動の形で返す（PPOとの比較・模倣の基準。#171 Phase 3b）
        pp.lookahead_override, pp.speed_override = ld, None
        n = len(pp.trace)
        target, _, _ = pp.plan(v.x, v.y, v.theta, v.speed)
        del pp.trace[n:]  # 先読みの計算のために呼んだだけ。走行ログには、残さない
        return np.array([env.action_for_lookahead(ld), env.action_for_target_speed(target / env.vehicle.params.max_speed)], dtype=np.float32)

    return act


def model_factory(model, deterministic: bool = True) -> PolicyFactory:
    def factory(_env):
        return lambda obs: model.predict(obs, deterministic=deterministic)[0]

    return factory


def evaluate(
    policy_factory: PolicyFactory, seeds, *, reward_config=None, vehicle_params=None, action_mode="continuous",
    reaction="none", offtrack_mode="respawn", time_limit_ratio=None, conditions=None,
) -> dict:
    """各シードのコースを、固定スタート位置から1周走らせて集計する。``conditions`` で、コースの条件を指定できる（既定は広い道）。"""
    done_ok, lap_times, lat, speeds, deltas, off = [], [], [], [], [], 0
    edges, inners = [], []  # 境界への近さ（#179）。0なら、十分に離れている
    for sd in seeds:
        env = RacingEnv(
            seeds=[sd],
            randomize_start=False,
            reward_config=reward_config,
            vehicle_params=vehicle_params,
            action_mode=action_mode,
            reaction=reaction,
            offtrack_mode=offtrack_mode,
            conditions=conditions,
            **({} if time_limit_ratio is None else {"time_limit_ratio": time_limit_ratio}),
        )
        obs, _ = env.reset(seed=sd)
        act = policy_factory(env)
        term = trunc = False
        info: dict = {}
        while not (term or trunc):
            obs, _, term, trunc, info = env.step(act(obs))
            lat.append(abs(info["lateral"]))
            speeds.append(info["speed"])
            deltas.append(info["action_delta"])
            edges.append(info["edge_closeness"])
            inners.append(info["inner_closeness"])
        done_ok.append(bool(info["is_success"]))
        off += int(info.get("off_track_events", int(info["off_track"])))
        if info["is_success"]:
            lap_times.append(info["lap_time"])
    n = len(done_ok)
    return {
        "episodes": n,
        "completion_rate": sum(done_ok) / n,
        "mean_lap_time": float(np.mean(lap_times)) if lap_times else None,
        "mean_abs_lateral": float(np.mean(lat)),
        "off_track_count": off,
        "max_speed": float(np.max(speeds)),
        "mean_action_delta": float(np.mean(deltas)),
        "mean_speed": float(np.mean(speeds)),
        # 境界への接近（#179）。割合は、全ステップのうち、近づいた（近さ>0）ステップの割合。平均は、近さ（0〜1）の平均
        "edge_approach_rate": float(np.mean(np.asarray(edges) > 0)),
        "mean_edge_closeness": float(np.mean(edges)),
        "inner_approach_rate": float(np.mean(np.asarray(inners) > 0)),
        "mean_inner_closeness": float(np.mean(inners)),
    }


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--split", choices=SPLITS, default="test")
    p.add_argument("--n", type=int, default=50, help="評価するコース数")
    p.add_argument("--model", help="学習済みモデル(zip)。省略時はPure Pursuitのみ")
    p.add_argument("--action-mode", choices=["continuous", "discrete", "lookahead", "lookahead_speed"], default="continuous")
    p.add_argument("--reaction", choices=["none", "fast", "human"], default="none", help="反応の速さ")
    args = p.parse_args(argv)
    seeds = list(SPLITS[args.split])[: args.n]
    result = {"pure_pursuit": evaluate(pure_pursuit_factory, seeds, action_mode=args.action_mode, reaction=args.reaction)}
    if args.model:
        from stable_baselines3 import PPO

        result["ppo"] = evaluate(model_factory(PPO.load(args.model, device="cpu")), seeds, action_mode=args.action_mode, reaction=args.reaction)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
