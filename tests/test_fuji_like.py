"""富士を元に一部変えた練習用コース（shape=fuji_like。#117）のテスト。学習は実行しない。"""

import numpy as np
import pytest

from toio_racer import mat
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.simulator import layouts
from toio_racer.simulator.generator import ANY_SHAPES, SHAPES, CourseConditions, generate_track
from toio_racer.simulator.svg_layouts import shape_gap

COND = CourseConditions(width=(12.0, 20.0), fit_a4=True, min_radius_ratio=0.4, shape="fuji_like")
SEEDS = range(8)


@pytest.fixture(scope="module")
def tracks():
    return [generate_track(s, conditions=COND) for s in SEEDS]


def test_fuji_like_is_a_shape_but_not_mixed_into_any():
    assert "fuji_like" in SHAPES
    assert "fuji_like" not in ANY_SHAPES  # any に混ぜると、既存のシードの結果が変わってしまう


def test_generates_valid_closed_courses_that_fit_a4(tracks):
    aw, ah, _ = mat.a4_fit_area()
    for t in tracks:
        assert t.closed and t.name.startswith("fuji_like")
        assert 12.0 <= t.width <= 20.0
        assert t.min_radius() >= 0.4 * t.width - 1e-6
        assert t.min_separation() >= 1.15 * t.width - 1e-6
        size = t.points.max(axis=0) - t.points.min(axis=0)
        assert size[0] + t.width <= aw + 1e-6 and size[1] + t.width <= ah + 1e-6  # 路面を含めて、A4に収まる


def test_same_seed_gives_same_course_and_different_seeds_differ(tracks):
    again = generate_track(3, conditions=COND)
    assert np.allclose(again.points, tracks[3].points) and again.width == tracks[3].width
    assert not np.allclose(tracks[0].points.shape, (0,)) and shape_gap(tracks[0].points, tracks[1].points) > 0.003


def test_differs_from_the_real_fuji_but_stays_fuji_like(tracks):
    """元の富士（試験用の固定コース）とは、必ず違う形。でも、教習所・オーバルほどは離れない（富士の特徴が残る）。"""
    real = layouts.layout_points("fuji_svg")
    other = min(shape_gap(real, layouts.layout_points(n)) for n in ("driving_school_svg", "oval"))
    for t in tracks:
        gap = shape_gap(t.points, real)
        assert 0.005 < gap < other, (t.name, gap, other)


def windiness(points: np.ndarray) -> float:
    """曲がりくねり具合: 中心線の長さ ÷ 対角線の長さ（直線・ただの輪は小さく、ヘアピンやS字が多いほど大きい）。"""
    length = np.linalg.norm(np.diff(np.vstack([points, points[0]]), axis=0), axis=1).sum()
    return float(length / np.linalg.norm(points.max(axis=0) - points.min(axis=0)))


def test_keeps_the_fuji_features_and_is_not_just_a_smooth_loop(tracks):
    """丸めすぎて、ただの輪になっていない（ヘアピン・S字が残る）。"""
    real = windiness(layouts.layout_points("fuji_svg"))
    oval = windiness(layouts.layout_points("oval"))
    for t in tracks:
        w = windiness(t.points)
        assert w > 0.9 * real and w > 1.2 * oval, (t.name, w, real, oval)  # ただの輪は、オーバルに近い（約2.2〜2.5）


def test_default_conditions_are_rejected_with_a_helpful_message():
    with pytest.raises(ValueError, match="細い道向け"):
        generate_track(0, conditions=CourseConditions(shape="fuji_like"))


def test_parse_and_env():
    cond = CourseConditions.parse(["shape=fuji_like", "width=12-20", "fit_a4=true", "min_radius_ratio=0.4"])
    assert cond.shape == "fuji_like" and cond.validate() is cond
    env = RacingEnv(seeds=range(2), conditions=cond, action_mode="discrete")
    env.reset(seed=0)
    for _ in range(5):
        env.step(2)  # いちばん速い前進
