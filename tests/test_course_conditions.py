"""コース条件（#10）のテスト。学習は実行しない。"""

import numpy as np
import pytest

from toio_racer.environment.racing_env import RacingEnv
from toio_racer.simulator.generator import PRESETS, CourseConditions, generate_track


def test_default_conditions_do_not_change_existing_courses():
    a = generate_track(20024)
    b = generate_track(20024, conditions=CourseConditions())
    assert np.array_equal(a.points, b.points) and a.width == b.width


def test_same_conditions_and_seed_give_same_course():
    c = PRESETS["hard"]
    assert np.array_equal(generate_track(5, conditions=c).points, generate_track(5, conditions=c).points)


def test_presets_respect_their_ranges():
    for name, cond in PRESETS.items():
        for seed in range(20000, 20010):
            t = generate_track(seed, conditions=cond)
            assert cond.width[0] <= t.width <= cond.width[1], name


def test_difficulty_levels_are_ordered_by_curve_tightness():
    """難しさの指標（最小の曲率半径 / 幅）の中央値は、易しい > 標準 > 難しい。"""
    med = {}
    for name, cond in PRESETS.items():
        ratios = [
            generate_track(s, conditions=cond).min_radius() / generate_track(s, conditions=cond).width
            for s in range(20000, 20030)
        ]
        med[name] = float(np.median(ratios))
    assert med["easy"] > med["standard"] > med["hard"]


@pytest.mark.parametrize(
    "bad,word",
    [
        (dict(width=(60.0, 40.0)), "逆"),
        (dict(width=(0.0, 40.0)), "正の値"),
        (dict(width=(130.0, 140.0)), "広すぎ"),
        (dict(width=(80.0, 80.0), size=(20.0, 30.0)), "小さすぎ"),
    ],
)
def test_infeasible_conditions_are_rejected_with_reason(bad, word):
    with pytest.raises(ValueError) as e:
        CourseConditions(**bad).validate()
    assert word in str(e.value)


def test_parse_overrides_ranges():
    c = CourseConditions.parse(["width=40-60", "complexity=0.5"], CourseConditions.preset("easy"))
    assert c.width == (40.0, 60.0) and c.complexity == (0.5, 0.5)
    with pytest.raises(ValueError):
        CourseConditions.parse(["nope=1-2"])
    with pytest.raises(ValueError):
        CourseConditions.parse(["width=a-b"])


def test_env_generates_courses_within_conditions():
    cond = PRESETS["easy"]
    env = RacingEnv(seeds=range(30), conditions=cond)
    for _ in range(5):
        env.reset()
        assert cond.width[0] <= env.track.width <= cond.width[1]
