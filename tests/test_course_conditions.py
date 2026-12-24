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


# ---- コースの型（#33）----
from toio_racer.simulator.generator import SHAPES  # noqa: E402


@pytest.mark.parametrize("shape", [s for s in SHAPES if s not in ("mixed", "any", "fuji_like", "tough", "suzuka_like", "normal")])  # normal は3つの条件を混ぜる指定（tests/test_course_choices.py）、any は型を混ぜる指定、fuji_like・suzuka_like は細い道の条件が必要（tests/test_fuji_like.py）
def test_each_shape_generates_valid_closed_courses(shape):
    cond = CourseConditions(shape=shape)
    for seed in range(20000, 20012):
        t = generate_track(seed, conditions=cond)
        assert t.closed and t.min_radius() >= 0.8 * t.width and t.min_separation() >= 1.15 * t.width
        assert (t.points.max(0) - t.points.min(0)).max() <= 360.5
        assert t.name.startswith(shape)


@pytest.mark.parametrize("shape", [s for s in SHAPES if s not in ("mixed", "fuji_like", "tough", "suzuka_like", "normal")])
def test_shape_is_reproducible(shape):
    cond = CourseConditions(shape=shape)
    assert np.array_equal(generate_track(7, conditions=cond).points, generate_track(7, conditions=cond).points)


def test_shapes_have_their_characteristic_forms():
    oval = generate_track(20001, conditions=CourseConditions(shape="oval"))
    hairpin = generate_track(20001, conditions=CourseConditions(shape="hairpin"))
    # 楕円はなめらか。ヘアピン（直線2本とUターン）は、曲率半径の最小が小さい
    assert oval.min_radius() / oval.width > hairpin.min_radius() / hairpin.width
    # ヘアピンは、細長い
    w, h = hairpin.points.max(0) - hairpin.points.min(0)
    assert max(w, h) / min(w, h) > 1.8


def test_invalid_shape_and_parse():
    with pytest.raises(ValueError) as e:
        CourseConditions(shape="zigzag").validate()
    assert "oval" in str(e.value)
    c = CourseConditions.parse(["shape=hairpin", "width=44-50"])
    assert c.shape == "hairpin" and c.width == (44.0, 50.0)
    assert c.to_dict()["shape"] == "hairpin"


def test_shape_works_in_env():
    env = RacingEnv(seeds=range(5), conditions=CourseConditions(shape="chicane"))
    env.reset()
    assert env.track.name.startswith("chicane")


# ---- 難しい（#232）: 富士のような、細い道・左右のカーブ・ヘアピン・切り返し ----
def test_hard_preset_is_narrow_and_tight_like_the_fixed_courses():
    from toio_racer.simulator.generator import PRESETS, TOUGH_SHAPES

    hard = PRESETS["hard"]
    assert hard.shape == "tough" and hard.fit_a4 and hard.min_radius_ratio == 0.4
    assert hard.width[1] <= 20.0  # 固定コース（約16〜19）と同じ細さ（約28mm以下）
    assert set(TOUGH_SHAPES) == {"fuji_like", "hairpin", "chicane", "driving_school_like"}


def test_hard_preset_mixes_the_four_shapes_by_seed_and_always_generates():
    from toio_racer.simulator.generator import PRESETS, TOUGH_SHAPES

    names = set()
    for seed in range(1, 17):
        t = generate_track(seed, conditions=PRESETS["hard"])
        assert t.closed and t.min_separation() >= 1.15 * t.width
        assert t.min_radius() >= 0.4 * t.width * 0.99  # 曲がりの下限（固定コースと同じ）
        names.add(t.name.split()[0])
    assert names == set(TOUGH_SHAPES)  # 4つの型が、シードに応じて混ざる
    a = generate_track(7, conditions=PRESETS["hard"])
    assert np.array_equal(a.points, generate_track(7, conditions=PRESETS["hard"]).points)  # 同じシードは、同じ形


# ---- 教習所風（#297）: 直角に近い角の連続を、学習用の道に入れる ----
def test_driving_school_like_generates_drivable_courses_with_right_angle_corners():
    """教習所風は、走行不能な道を検査で除き、直角に近い角（向きの変化の合計が大きい）を持つ。"""
    cond = CourseConditions.parse(["width=14-20", "fit_a4=true", "min_radius_ratio=0.4", "shape=driving_school_like"])
    for seed in range(20):
        t = generate_track(seed, conditions=cond)
        assert t.name.startswith("driving_school_like") and t.closed
        assert t.min_radius() >= 0.4 * t.width * 0.99
        assert t.min_separation() >= 1.15 * t.width
        # 1周の向きの変化（絶対値の合計）は、楕円（2π）より大きい。クランクとS字で、逆向きの曲がりが入るため
        assert t.bend_ahead(0.0, t.length) > 2 * np.pi * 1.2


def test_driving_school_like_is_not_the_fixed_driving_school_course():
    """固定の教習所（評価用）そのものは、学習に出ない。形の傾向だけを、シードごとに変える。"""
    from toio_racer.simulator.layouts import layout_track

    fixed = layout_track("driving_school")
    cond = CourseConditions.parse(["width=14-20", "fit_a4=true", "min_radius_ratio=0.4", "shape=driving_school_like"])
    shapes = [generate_track(seed, conditions=cond) for seed in range(8)]
    for t in shapes:
        assert not (len(t.points) == len(fixed.points) and np.allclose(t.points, fixed.points))
    # シードごとに形が変わる（同じ形の繰り返しではない）
    assert len({round(t.length, 1) for t in shapes}) >= 4
