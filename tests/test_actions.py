"""選択式の操作のテスト。学習は実行しない（動きの検証だけ）。"""

import math

import pytest
from gymnasium.utils.env_checker import check_env

from toio_racer import benchmark
from toio_racer.environment.actions import ActionSet
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.learning.evaluate import pure_pursuit_factory


def env_at_start():
    env = RacingEnv(seeds=[3], randomize_start=False, action_mode="discrete")
    env.reset(seed=0)
    return env


def test_eleven_actions():
    env = env_at_start()
    assert env.action_space.n == 11
    names = [a.name for a in env.discrete_actions]
    assert names[:5] == ["前進（遅い）", "前進（ふつう）", "前進（速い）", "左に90度", "右に90度"]


def test_gymnasium_api_discrete():
    check_env(RacingEnv(seeds=range(3), action_mode="discrete"), skip_render_check=True)


@pytest.mark.parametrize("index,sign", [(3, 1), (4, -1)])
def test_turn_is_exactly_90_degrees_in_place(index, sign):
    env = env_at_start()
    v = env.vehicle
    x, y, th = v.x, v.y, v.theta
    env.step(index)
    assert math.hypot(v.x - x, v.y - y) < 1e-9
    d = (v.theta - th + math.pi) % (2 * math.pi) - math.pi
    assert d == pytest.approx(sign * math.pi / 2, abs=1e-6)


def test_forward_distance_depends_on_speed_level_and_time_is_fixed():
    dists = []
    for index in (0, 1, 2):
        env = env_at_start()
        v = env.vehicle
        x, y = v.x, v.y
        _, _, _, _, info = env.step(index)
        dists.append(math.hypot(v.x - x, v.y - y))
        assert info["elapsed"] == pytest.approx(ActionSet().step_time)
    vmax = env.vehicle.params.max_speed
    expected = [r * vmax * ActionSet().step_time for r in (0.3, 0.6, 1.0)]
    assert dists == pytest.approx(expected, abs=1e-4)


def test_three_curve_levels_turn_more_when_sharper():
    for first in (5, 8):  # 左 / 右
        turns = []
        for index in (first, first + 1, first + 2):
            env = env_at_start()
            th = env.vehicle.theta
            env.step(index)
            turns.append(abs(env.vehicle.theta - th))
        assert turns[0] < turns[1] < turns[2]


def test_action_set_is_configurable_and_validates_turn_speed():
    custom = ActionSet(forward_speeds=(0.2, 0.5, 0.8), step_time=1.0)
    env = RacingEnv(seeds=[3], action_mode="discrete", action_set=custom)
    assert env.discrete_actions[0].steps == 40
    with pytest.raises(ValueError):
        p = env.vehicle.params
        ActionSet(turn_time=0.05).build(p.wheel_base, p.max_speed)


def test_discrete_pure_pursuit_completes_fixed_courses():
    result = benchmark.run_benchmark(pure_pursuit_factory, action_mode="discrete")["summary"]
    assert result["completed"] == result["courses"]


def test_continuous_mode_unchanged():
    env = RacingEnv(seeds=[3], randomize_start=False)
    env.reset(seed=0)
    _, _, _, _, info = env.step([1.0, 1.0])
    assert info["elapsed"] == pytest.approx(0.05) and env.action_space.shape == (2,)
