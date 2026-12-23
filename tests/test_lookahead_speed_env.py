"""先読み距離と目標速度を、PPOが決める操作モード（lookahead_speed。#171 Phase 3b）。学習は、使わない。"""

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.controller.pure_pursuit import TARGET_SPEED_RANGE
from toio_racer.environment.observation import OBS_DIM
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.learning.evaluate import evaluate, pure_pursuit_factory
from toio_racer.learning.replay import run_lap


def oval_track():
    return next(c for c in benchmark.load() if c["id"] == "oval")["track"]


def make_env(**kw) -> RacingEnv:
    return RacingEnv(tracks=[oval_track()], randomize_start=False, action_mode="lookahead_speed", offtrack_mode="respawn", **kw)


def test_spaces_are_two_dimensional_action_and_sixteen_dimensional_observation():
    env = make_env()
    assert env.action_space.shape == (2,)
    assert env.observation_space.shape == (OBS_DIM + 3,)
    obs, _ = env.reset(seed=0)
    assert obs.shape == (OBS_DIM + 3,) and obs.dtype == np.float32 and env.observation_space.contains(obs)
    assert env.lookahead and env.speed_control and not env.discrete


def test_phase_2_mode_is_unchanged():
    env = RacingEnv(tracks=[oval_track()], action_mode="lookahead")
    obs, _ = env.reset(seed=0)
    assert obs.shape == (OBS_DIM + 2,) and env.action_space.shape == (1,) and env.speed_control is False


def test_action_maps_to_the_target_speed_range_and_is_invertible():
    env = make_env()
    env.reset(seed=0)
    lo, hi = TARGET_SPEED_RANGE
    assert env.target_speed_for_action(-1.0) == pytest.approx(lo) and env.target_speed_for_action(1.0) == pytest.approx(hi)
    assert env.target_speed_for_action(0.0) == pytest.approx((lo + hi) / 2)
    assert env.target_speed_for_action(9.0) == pytest.approx(hi) and env.target_speed_for_action(float("nan")) == pytest.approx((lo + hi) / 2)
    for ratio in (0.2, 0.5, 0.9, 1.0):
        assert env.target_speed_for_action(env.action_for_target_speed(ratio)) == pytest.approx(ratio)


def test_the_chosen_target_speed_sets_how_fast_the_car_goes():
    def final_speed(sp):
        env = make_env()
        env.reset(seed=0)
        for _ in range(40):
            env.step(np.array([0.0, sp], dtype=np.float32))
        return env.vehicle.speed

    slow, fast = final_speed(-1.0), final_speed(1.0)
    assert slow < fast
    p = make_env().vehicle.params
    assert slow == pytest.approx(p.max_speed * TARGET_SPEED_RANGE[0], rel=0.15)  # 直線では、決めた速さに近づく
    assert fast <= p.max_speed + 1e-6


def test_observation_carries_the_current_target_speed_action_and_the_info_reports_it():
    env = make_env()
    env.reset(seed=0)
    obs, _, _, _, info = env.step(np.array([0.2, -0.6], dtype=np.float32))
    assert obs[-1] == pytest.approx(-0.6) and obs[-3] == pytest.approx(0.2)  # 15次元の先頭2つ（先読み・曲がり）の前に、先読みの行動が入る
    assert info["target_speed"] == pytest.approx(env.target_speed_for_action(-0.6))


def test_abnormal_actions_do_not_break_the_env_and_a_short_action_uses_the_middle_speed():
    env = make_env()
    env.reset(seed=0)
    for act in ([float("nan"), float("inf")], [5.0, -5.0], [0.0]):
        obs, r, *_ = env.step(np.array(act, dtype=np.float32))
        assert np.isfinite(obs).all() and np.isfinite(r)
    assert env._sp_action == 0.0  # 要素が足りないときは、中間


def test_rule_baseline_returns_the_two_dimensional_action_and_laps_without_leaving_extra_trace():
    env = make_env()
    obs, _ = env.reset(seed=0)
    act = pure_pursuit_factory(env)
    a = act(obs)
    assert a.shape == (2,) and (np.abs(a) <= 1.0).all()
    assert len(env._pp.trace) == 0  # 基準の方策は、環境の走行ログを増やさない
    r = evaluate(pure_pursuit_factory, [0], action_mode="lookahead_speed")
    assert r["completion_rate"] > 0


def test_rule_baseline_finishes_a_fixed_course_with_its_trace():
    c = next(c for c in benchmark.load() if c["id"] == "fuji")
    lap = run_lap(pure_pursuit_factory, c["track"], "lookahead_speed", "none", "respawn", c.get("vehicle_params"))
    assert lap["completed"] and lap["respawns"] == 0
    tr = lap["trace"]
    assert len(tr["lookahead"]) == len(tr["speed"]) > 10 and tr["dt"] > 0
