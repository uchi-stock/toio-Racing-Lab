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


# ---- SVGから作った形（#65） ----
from toio_racer.simulator import svg_layouts  # noqa: E402


def test_parse_path_handles_lines_and_curves():
    pts = svg_layouts.parse_path("M 0,0 H 10 V 10 C 10,20 0,20 0,10 L 0,0 Z", n=8)
    assert np.allclose(pts[0], (0, 0)) and np.allclose(pts[2], (10, 10))
    assert pts[:, 1].max() > 10  # 曲線が、10より上へふくらむ


def test_relax_rounds_only_sharp_corners_and_leaves_gentle_ones():
    square = svg_layouts.resample(svg_layouts.parse_path("M 0,0 H 100 V 100 H 0 Z"), 2.0)
    assert svg_layouts._radii(square).min() < 5  # 直角の角は、半径がほぼ0
    rounded = svg_layouts.relax(square.copy(), 8.0)
    assert svg_layouts._radii(rounded).min() >= 8.0 * 0.9  # 指定した半径まで、丸められる
    assert (rounded.max(0) - rounded.min(0)).min() > 90  # 全体の形は、保たれる
    circle = np.c_[50 * np.cos(np.linspace(0, 2 * np.pi, 200, endpoint=False)), 50 * np.sin(np.linspace(0, 2 * np.pi, 200, endpoint=False))]
    assert np.allclose(svg_layouts.relax(circle.copy(), 8.0), circle)  # もともとゆるい曲がりは、動かない


@pytest.mark.parametrize("name", list(svg_layouts.SVG_LAYOUTS))
def test_svg_layout_fits_a4_with_its_own_narrow_road(name):
    t = layouts.layout_track(name)
    area_w, area_h, margin = mat.a4_fit_area()
    size = t.points.max(0) - t.points.min(0) + t.width
    assert size[0] <= area_w - 2 * margin + 0.5 and size[1] <= area_h - 2 * margin + 0.5
    assert t.width == svg_layouts.SVG_LAYOUTS[name][1] < 26.0  # v4（26）より狭い
    assert t.min_separation() >= 1.05 * t.width
    assert np.allclose((t.points.max(0) + t.points.min(0)) / 2, mat.MAT_CENTER, atol=0.5)


def test_svg_layouts_keep_the_original_silhouette_proportions():
    """元のSVGと縦横の比が、大きくは変わらない（等倍で縮小し、曲がりのきつい所だけを丸めている）。"""
    for name, (d, _, _) in svg_layouts.SVG_LAYOUTS.items():
        raw = svg_layouts.parse_path(d)
        bb = raw.max(0) - raw.min(0)
        t = layouts.layout_track(name)
        out = t.points.max(0) - t.points.min(0)
        want = sorted(bb / bb.max())  # 向き（縦横）は、大きく収まるほうに回すので、比だけを見る
        got = sorted(out / out.max())
        assert abs(want[0] - got[0]) < 0.12, name
