"""コースの印刷（PDF）のテスト。学習は実行しない。"""

import re

import numpy as np
import pytest

pytest.importorskip("reportlab")

from toio_racer import benchmark, mat, print_course as pc
from toio_racer.simulator.generator import generate_track


def test_plan_tiles_fits_one_page():
    plan = pc.plan_tiles(150, 200)
    assert plan.pages == 1 and not plan.landscape


def test_plan_tiles_overlaps_and_covers_the_course():
    plan = pc.plan_tiles(339, 328)
    assert (plan.cols, plan.rows) == (2, 2)
    # 重なりを引いた幅 × 枚数 + 重なり分 が、コース全体を覆う
    assert plan.cols * (plan.area_w - pc.OVERLAP_MM) + pc.OVERLAP_MM >= plan.course_w
    assert plan.rows * (plan.area_h - pc.OVERLAP_MM) + pc.OVERLAP_MM >= plan.course_h


def test_landscape_chosen_when_fewer_pages():
    # 横長のコースは、横向きの用紙のほうが枚数が少ない
    assert pc.plan_tiles(380, 150).landscape is True


def test_edges_are_one_road_width_apart():
    track = generate_track(20024)
    left, right = pc.road_edges(track)
    assert np.allclose(np.linalg.norm(left - right, axis=1), track.width)


def test_scale_is_real_size():
    """路面の大きさ（mm）は、ユニット×縮尺 + 周りの余白。"""
    track = generate_track(20024)
    _, w1, h1 = pc.course_extent(track, 1.0)
    _, w2, h2 = pc.course_extent(track, 2.0)
    assert (w2 - 2 * pc.PAD_MM) == pytest.approx(2 * (w1 - 2 * pc.PAD_MM))
    assert (h2 - 2 * pc.PAD_MM) == pytest.approx(2 * (h1 - 2 * pc.PAD_MM))


@pytest.mark.parametrize("style", ["paper", "film"])
def test_pdf_has_expected_pages_and_a4(tmp_path, style):
    track = benchmark.load()[0]["track"]
    out = tmp_path / "c.pdf"
    plan = pc.render_pdf(track, out, title="t", style=style)
    data = out.read_bytes().decode("latin-1")
    assert data.startswith("%PDF")
    assert len(re.findall(r"/Type /Page\b(?!s)", data)) == plan.pages
    boxes = re.findall(r"/MediaBox \[ ?0 0 ([\d.]+) ([\d.]+) ?\]", data)
    assert len(boxes) == plan.pages
    for w, h in boxes:  # A4（pt）。向きは縦か横
        assert sorted((float(w), float(h))) == pytest.approx([595.28, 841.89], abs=0.1)


def test_invalid_style_rejected(tmp_path):
    with pytest.raises(ValueError):
        pc.render_pdf(generate_track(20024), tmp_path / "x.pdf", title="t", style="oops")


def test_build_all_makes_four_pdfs_per_fixed_course(tmp_path):
    rows = pc.build_all(tmp_path)
    assert len(rows) == 4 * len(benchmark.COURSES)  # 紙・フィルム・A4 1枚・A3マット
    assert all((tmp_path / r["file"]).stat().st_size > 1000 for r in rows)
    one = [r for r in rows if r["style"] == "1page"]
    assert len(one) == len(benchmark.COURSES) and all(r["pages"] == 1 for r in one)
    a3 = [r for r in rows if r["style"] == "a3-mat"]
    assert len(a3) == len(benchmark.COURSES) and all(r["pages"] == 1 for r in a3)


# ---- 公式プレイマット（A3横）の座標（#41）----
def test_mat_pdf_is_a3_landscape_single_page(tmp_path):
    track = benchmark.load()[0]["track"]
    out = tmp_path / "m.pdf"
    info = pc.render_mat_pdf(track, out, title="t")
    data = out.read_bytes().decode("latin-1")
    assert len(re.findall(r"/Type /Page\b(?!s)", data)) == 1
    (w, h), = re.findall(r"/MediaBox \[ ?0 0 ([\d.]+) ([\d.]+) ?\]", data)
    assert (float(w), float(h)) == pytest.approx([420 / 25.4 * 72, 297 / 25.4 * 72], abs=0.1)  # A3横
    assert info["road_mm"] == pytest.approx(track.width * mat.MM_PER_UNIT)


def test_mat_pdf_rejects_course_outside_the_mat(tmp_path):
    big = benchmark.load(benchmark.path_for("v1"))[0]["track"]  # v1のコースは、マットに載らない
    with pytest.raises(ValueError):
        pc.render_mat_pdf(big, tmp_path / "x.pdf", title="t")


def test_real_size_pages_tell_where_to_put_the_course_on_the_mat(tmp_path):
    track = benchmark.load()[0]["track"]
    plan = pc.render_pdf(track, tmp_path / "c.pdf", title="t")
    assert plan.mat_left_mm is not None and plan.mat_top_mm is not None
    # コースの枠は、マットの内側（A3の幅・高さの範囲）にある
    assert 0 <= plan.mat_left_mm and plan.mat_left_mm + plan.course_w <= mat.MAT_PAGE_MM[0] + 1
    assert 0 <= plan.mat_top_mm and plan.mat_top_mm + plan.course_h <= mat.MAT_PAGE_MM[1] + 1.5
    one = pc.render_pdf(track, tmp_path / "o.pdf", title="t", fit_one_page=True)
    assert one.mat_left_mm is None  # 縮小したときは、実寸ではないので、置き場所は書かない


# ---- A4 1枚に収める（#36）----
def test_fit_one_page_makes_a_single_reduced_page(tmp_path):
    track = generate_track(20024)
    full = pc.render_pdf(track, tmp_path / "full.pdf", title="t")
    assert full.pages > 1
    one = pc.render_pdf(track, tmp_path / "one.pdf", title="t", fit_one_page=True)
    assert one.pages == 1
    assert one.scale < pc.MM_PER_UNIT
    assert one.road_mm == pytest.approx(track.width * one.scale)


def test_fit_scale_keeps_actual_size_when_it_already_fits(tmp_path):
    from toio_racer.simulator.track import Track
    import numpy as np
    t = np.linspace(0, 2 * np.pi, 200, endpoint=False)
    small = Track(np.stack([40 * np.cos(t) + 100, 30 * np.sin(t) + 100], axis=1), 20.0, closed=True, spacing=2.0)
    assert pc.fit_scale(small) == pc.MM_PER_UNIT
    plan = pc.render_pdf(small, tmp_path / "s.pdf", title="t", fit_one_page=True)
    assert plan.pages == 1 and plan.scale == pc.MM_PER_UNIT


def test_narrow_road_warning(tmp_path):
    track = generate_track(20024)
    one = pc.render_pdf(track, tmp_path / "one.pdf", title="t", fit_one_page=True)
    assert one.road_mm < pc.TOIO_WIDTH_MM
    assert "narrower than toio" in pc.road_warning(one)
    # 実寸なら、道幅は toio より広いので、警告は出ない
    full = pc.render_pdf(track, tmp_path / "full.pdf", title="t")
    assert pc.road_warning(full) is None
