"""規則からの修正を、PPOが決める操作モード（lookahead_speed_residual。#171 Phase 3c）。学習は、使わない。"""

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.controller.pure_pursuit import LOOKAHEAD_RANGE, TARGET_SPEED_RANGE
from toio_racer.environment.observation import OBS_DIM
from toio_racer.environment.racing_env import RESIDUAL_LOOKAHEAD, RESIDUAL_SPEED, RacingEnv
from toio_racer.learning.evaluate import pure_pursuit_factory
from toio_racer.learning.replay import run_lap

MODE = "lookahead_speed_residual"
COURSES = benchmark.load(benchmark.path_for("v7"))


def make_env(course_id: str = "oval") -> RacingEnv:
    c = next(c for c in COURSES if c["id"] == course_id)
    return RacingEnv(tracks=[c["track"]], randomize_start=False, action_mode=MODE, offtrack_mode="respawn", vehicle_params=c["vehicle_params"])


def test_spaces_are_the_same_shape_as_lookahead_speed():
    env = make_env()
    assert env.residual and env.lookahead and env.speed_control and not env.discrete
    assert env.action_space.shape == (2,) and env.observation_space.shape == (OBS_DIM + 3,)
    obs, _ = env.reset(seed=0)
    assert env.observation_space.contains(obs)


def test_unknown_mode_error_lists_the_new_mode():
    with pytest.raises(ValueError, match=MODE):
        RacingEnv(action_mode="nope")


@pytest.mark.parametrize("course_id", [c["id"] for c in COURSES])
def test_zero_action_is_the_rule_itself(course_id):
    # 行動0＝規則そのもの。出発点が、規則の基準と同じ（学習が、規則より悪くなりにくい）
    c = next(c for c in COURSES if c["id"] == course_id)
    rule = run_lap(pure_pursuit_factory, c["track"], "lookahead_speed", vehicle_params=c["vehicle_params"])
    zero = run_lap(pure_pursuit_factory, c["track"], MODE, vehicle_params=c["vehicle_params"])
    assert zero["completed"] == rule["completed"] is True
    assert zero["lap_time"] == pytest.approx(rule["lap_time"], abs=0.15)
    assert zero["respawns"] == rule["respawns"]


def test_rule_baseline_for_the_residual_mode_is_all_zero():
    env = make_env()
    obs, _ = env.reset(seed=0)
    act = pure_pursuit_factory(env)(obs)
    assert act.shape == (2,) and not act.any()


def test_action_is_added_to_the_rule_values_and_kept_in_range():
    base, up, down = make_env(), make_env(), make_env()
    for env in (base, up, down):
        env.reset(seed=0)
    _, _, _, _, i0 = base.step(np.zeros(2, dtype=np.float32))
    _, _, _, _, i1 = up.step(np.ones(2, dtype=np.float32))
    _, _, _, _, i2 = down.step(-np.ones(2, dtype=np.float32))
    lo_ld, hi_ld = LOOKAHEAD_RANGE
    lo_sp, hi_sp = TARGET_SPEED_RANGE
    assert i1["lookahead"] == pytest.approx(min(hi_ld, i0["lookahead"] + RESIDUAL_LOOKAHEAD))
    assert i2["lookahead"] == pytest.approx(max(lo_ld, i0["lookahead"] - RESIDUAL_LOOKAHEAD))
    assert i1["target_speed"] == pytest.approx(min(hi_sp, i0["target_speed"] + RESIDUAL_SPEED))
    assert i2["target_speed"] == pytest.approx(max(lo_sp, i0["target_speed"] - RESIDUAL_SPEED))
    for info in (i0, i1, i2):  # 記録には、範囲に収めた値が残る
        assert lo_ld <= info["lookahead"] <= hi_ld and lo_sp <= info["target_speed"] <= hi_sp


def test_abnormal_actions_do_not_break_the_run():
    env = make_env("fuji")
    env.reset(seed=0)
    for a in (np.array([np.nan, np.inf], dtype=np.float32), np.array([9.0, -9.0], dtype=np.float32), np.zeros(1, dtype=np.float32)):
        obs, reward, _, _, info = env.step(a)
        assert np.isfinite(obs).all() and np.isfinite(reward)
        assert LOOKAHEAD_RANGE[0] <= info["lookahead"] <= LOOKAHEAD_RANGE[1]


def test_the_other_modes_are_unchanged():
    env = RacingEnv(tracks=[COURSES[0]["track"]], action_mode="lookahead_speed")
    assert not env.residual and env.lookahead and env.speed_control
