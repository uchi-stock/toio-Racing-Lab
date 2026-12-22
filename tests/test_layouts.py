"""手で設計したコースの形のテスト（#62）。学習は実行しない。"""

import numpy as np
import pytest

from toio_racer import mat
from toio_racer.simulator import layouts
from toio_racer.simulator.track import Track


def test_turtle_closes_the_loop_and_keeps_the_radius():
    # 丸みをつけた長方形（横40・縦30の直線）。自動で決まる直線は、横と縦の2本
    pts = layouts.turtle_closed([
        ("S", None), ("A", 20.0, 90.0), ("S", None), ("A", 20.0, 90.0),
        ("S", 40.0), ("A", 20.0, 90.0), ("S", 30.0), ("A", 20.0, 90.0),
    ])
    assert np.allclose(pts[0], (0.0, 0.0))
    size = pts.max(0) - pts.min(0)
    assert size[0] == pytest.approx(40.0 + 40.0, abs=1.0) and size[1] == pytest.approx(30.0 + 40.0, abs=1.0)
    assert Track(pts, 10.0, closed=True).min_radius() == pytest.approx(20.0, rel=0.1)  # 指定した半径が保たれる


def test_turtle_rejects_a_turn_total_that_is_not_a_full_circle():
    with pytest.raises(ValueError):
        layouts.turtle_closed([("S", None), ("A", 30.0, 90.0), ("S", None)])


def test_turtle_needs_exactly_two_free_straights():
    with pytest.raises(ValueError):
        layouts.turtle_closed([("S", None), ("A", 30.0, 360.0)])


@pytest.mark.parametrize("name", list(layouts.LAYOUTS))
def test_layout_is_a_valid_course_inside_a4(name):
    t = layouts.layout_track(name)
    area_w, area_h, margin = mat.a4_fit_area()
    size = t.points.max(0) - t.points.min(0) + t.width
    assert size[0] <= area_w - 2 * margin and size[1] <= area_h - 2 * margin
    assert t.min_separation() >= 1.15 * t.width  # 自分自身と、重ならない
    assert t.min_radius() >= 0.7 * t.width  # toioが曲がれる
    assert np.allclose((t.points.max(0) + t.points.min(0)) / 2, mat.MAT_CENTER, atol=0.5)  # マットの中心


def test_fillet_polygon_rounds_a_square():
    pts = layouts.fillet_polygon([(-50, -50, 10), (50, -50, 10), (50, 50, 10), (-50, 50, 10)])
    assert pts.max(0)[0] == pytest.approx(50.0) and pts.min(0)[1] == pytest.approx(-50.0)
    assert not any(np.allclose(p, (50, 50)) for p in pts)  # 角は、丸められている
