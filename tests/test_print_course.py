"""コースの印刷（PDF）のテスト。学習は実行しない。"""

import re

import numpy as np
import pytest

pytest.importorskip("reportlab")

from toio_racer import benchmark, print_course as pc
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


def test_build_all_makes_two_pdfs_per_fixed_course(tmp_path):
    rows = pc.build_all(tmp_path)
    assert len(rows) == 2 * len(benchmark.COURSES)
    assert all((tmp_path / r["file"]).stat().st_size > 1000 for r in rows)
