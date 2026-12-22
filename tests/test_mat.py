"""公式プレイマットの座標・変換・コースの収まりのテスト（#41）。学習は実行しない。"""

import math

import numpy as np
import pytest

from toio_racer import mat
from toio_racer.simulator.generator import CourseConditions, generate_track


def test_constants_match_the_official_template():
    assert mat.MAT_X == (98.0, 402.0) and mat.MAT_Y == (142.0, 358.0)
    assert mat.MAT_PAGE_MM == (420.0, 297.0)
    # 縮尺は、A3の幅・高さの両方から求めた値に近い
    assert 420 / 304 == pytest.approx(mat.MM_PER_UNIT, rel=0.01)
    assert 297 / 216 == pytest.approx(mat.MM_PER_UNIT, rel=0.01)
    assert mat.MAT_CENTER == (250.0, 250.0)


def test_coordinate_roundtrip_and_flip():
    for p in [(98, 142), (402, 358), (250, 250), (123.4, 321.0)]:
        assert mat.toio_to_sim(*mat.sim_to_toio(*p)) == pytest.approx(p)
    # マットの矩形は、変換しても同じ矩形になる（y の反転の軸が、矩形の中央だから）
    assert mat.sim_to_toio(98, 142) == (98, 358) and mat.sim_to_toio(402, 358) == (402, 142)
    assert mat.sim_to_toio(250, 250) == (250, 250)


def test_pose_conversion_flips_angle_sign():
    x, y, deg = mat.sim_to_toio_pose(300, 200, math.radians(90))  # シミュレーターで上向き
    assert (x, y) == (300, 300) and deg == pytest.approx(270)  # toio座標（y下向き）では、角度270度（画面の上）
    for th in (-3.0, -1.0, 0.0, 0.5, 2.9):
        sx, sy, back = mat.toio_to_sim_pose(*mat.sim_to_toio_pose(300, 200, th))
        assert (sx, sy) == pytest.approx((300, 200)) and back == pytest.approx(th)


def test_page_position_of_corners():
    # シミュレーターの左下（x98, y142）は、ページの左下（左から0mm、上から 216×縮尺 mm）
    assert mat.to_page_mm(98, 358) == pytest.approx((0.0, 0.0))  # 左上
    x, y = mat.to_page_mm(402, 142)  # 右下
    assert x == pytest.approx(304 * mat.MM_PER_UNIT) and y == pytest.approx(216 * mat.MM_PER_UNIT)
    assert x <= mat.MAT_PAGE_MM[0] and y <= mat.MAT_PAGE_MM[1] + 1.5  # 縮尺の導出の誤差の範囲


@pytest.mark.parametrize("shape", ["mixed", "oval", "s_curve", "hairpin", "chicane"])
def test_fit_mat_courses_stay_inside_the_mat(shape):
    cond = CourseConditions(width=(40, 52), shape=shape, fit_mat=True)
    for seed in range(20000, 20020):
        t = generate_track(seed, conditions=cond)
        lo, hi = t.points.min(0) - t.half_width, t.points.max(0) + t.half_width
        # 路面を含めて、縁から余白を残して、マットの内側に収まる
        assert lo[0] >= mat.MAT_X[0] + mat.MAT_MARGIN - 1e-6 and hi[0] <= mat.MAT_X[1] - mat.MAT_MARGIN + 1e-6
        assert lo[1] >= mat.MAT_Y[0] + mat.MAT_MARGIN - 1e-6 and hi[1] <= mat.MAT_Y[1] - mat.MAT_MARGIN + 1e-6
        assert t.min_radius() >= 0.8 * t.width and t.min_separation() >= 1.15 * t.width


def test_default_conditions_are_unchanged_by_fit_mat_option():
    a = generate_track(20024)
    b = generate_track(20024, conditions=CourseConditions(fit_mat=False))
    assert np.array_equal(a.points, b.points)
    assert (a.points.max(0) - a.points.min(0)).max() > 216  # 従来のコースは、マットの高さに収まらない


def test_fit_mat_condition_parse_and_validation():
    c = CourseConditions.parse(["fit_mat=true", "width=40-50"])
    assert c.fit_mat is True and c.to_dict()["fit_mat"] is True
    assert CourseConditions.parse(["fit_mat=off"]).fit_mat is False
    with pytest.raises(ValueError):
        CourseConditions.parse(["fit_mat=maybe"])
    with pytest.raises(ValueError):  # マットの高さに対して、広すぎる幅
        CourseConditions(width=(40, 120), fit_mat=True).validate()
