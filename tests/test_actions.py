"""選択式の操作のテスト。学習は実行しない（動きの検証だけ）。"""

import math

import numpy as np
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


def test_thirteen_actions():
    env = env_at_start()
    assert env.action_space.n == 13
    names = [a.name for a in env.discrete_actions]
    assert names[:5] == ["前進（遅い）", "前進（ふつう）", "前進（速い）", "左に90度", "右に90度"]
    assert names[11:] == ["左に45度", "右に45度"]  # 以前の番号は変えず、末尾に足す（#76）


def test_gymnasium_api_discrete():
    check_env(RacingEnv(seeds=range(3), action_mode="discrete"), skip_render_check=True)


@pytest.mark.parametrize("index,sign,degrees", [(3, 1, 90), (4, -1, 90), (11, 1, 45), (12, -1, 45)])
def test_turn_is_exactly_the_stated_angle_in_place(index, sign, degrees):
    env = env_at_start()
    v = env.vehicle
    x, y, th = v.x, v.y, v.theta
    env.step(index)
    assert math.hypot(v.x - x, v.y - y) < 1e-9
    d = (v.theta - th + math.pi) % (2 * math.pi) - math.pi
    assert d == pytest.approx(sign * math.radians(degrees), abs=1e-6)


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
    expected = [r * vmax * ActionSet().step_time for r in ActionSet().forward_speeds]
    assert dists == pytest.approx(expected, abs=1e-4)
    assert dists == sorted(dists)  # 速さの段階が上がるほど、遠くへ進む
    assert max(dists) <= 20.0  # 1回の前進は、20ユニットまで（#66）


def test_no_single_operation_moves_more_than_20_units():
    """前進・カーブのどの操作も、車の中心は、20ユニット以内にしか進まない（#66）。"""
    for index in range(13):
        if index in (3, 4, 11, 12):  # その場の旋回は、進まない
            continue
        env = env_at_start()
        v = env.vehicle
        x, y = v.x, v.y
        env.step(index)
        assert math.hypot(v.x - x, v.y - y) <= 20.0 + 1e-6, index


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


@pytest.mark.parametrize("version", ["v4", "v5"])
def test_discrete_pure_pursuit_completes_fixed_courses(version):
    """選択式の基準は、v4（道幅26）と、v5の狭く急な富士・教習所（道幅16・14）を、どちらも完走する（#67）。"""
    courses = benchmark.load(benchmark.path_for(version))
    result = benchmark.run_benchmark(pure_pursuit_factory, courses, action_mode="discrete")["summary"]
    assert result["completed"] == result["courses"] == 3


def test_discrete_pure_pursuit_never_picks_an_operation_that_leaves_the_road():
    """道の端ぎりぎりで、外へ向かっているとき、コースアウトする操作を選ばない。"""
    from toio_racer.controller.pure_pursuit import DiscretePurePursuit
    from toio_racer.simulator.layouts import layout_track

    track = layout_track("fuji_svg")
    pp = DiscretePurePursuit(track)
    s = track.length * 0.3
    x, y = track.points_at(s)[0]
    heading = track.heading_at(s)
    left = np.array([-np.sin(heading), np.cos(heading)])
    x, y = np.array([x, y]) + left * (track.half_width - 1.0)  # 左の端から1ユニット内側
    theta = heading + np.radians(25)  # 外（左）へ向いている
    op = pp.action_index(x, y, theta, 0.0)
    assert pp._roll((x, y, theta), op, track.project((x, y))[3]) is not None


def test_continuous_mode_unchanged():
    env = RacingEnv(seeds=[3], randomize_start=False)
    env.reset(seed=0)
    _, _, _, _, info = env.step([1.0, 1.0])
    assert info["elapsed"] == pytest.approx(0.05) and env.action_space.shape == (2,)
