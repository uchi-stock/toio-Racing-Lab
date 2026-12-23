"""コースの印刷（PDF）のテスト。学習は実行しない。印刷は、1枚だけ（#47）。"""

import re

import numpy as np
import pytest

pytest.importorskip("reportlab")

from toio_racer import benchmark, mat, print_course as pc
from toio_racer.simulator.generator import generate_track


def media_boxes(path):
    data = path.read_bytes().decode("latin-1")
    pages = len(re.findall(r"/Type /Page\b(?!s)", data))
    boxes = re.findall(r"/MediaBox \[ ?0 0 ([\d.]+) ([\d.]+) ?\]", data)
    return data, pages, [(float(w), float(h)) for w, h in boxes]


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


# ---- A4横 1枚・実寸 ----
@pytest.mark.parametrize("style", ["paper", "film"])
def test_a4_pdf_is_one_landscape_page(tmp_path, style):
    track = benchmark.load(benchmark.path_for("v5"))[0]["track"]  # A4に収まるのは、v5まで（v6はA3）
    out = tmp_path / "c.pdf"
    info = pc.render_a4_pdf(track, out, title="t", style=style)
    data, pages, boxes = media_boxes(out)
    assert data.startswith("%PDF") and pages == 1
    (w, h), = boxes
    assert (w, h) == pytest.approx([297 / 25.4 * 72, 210 / 25.4 * 72], abs=0.1)  # A4横
    assert info["road_mm"] == pytest.approx(track.width * mat.MM_PER_UNIT)


def test_invalid_style_rejected(tmp_path):
    track = benchmark.load()[0]["track"]
    with pytest.raises(ValueError):
        pc.render_a4_pdf(track, tmp_path / "x.pdf", title="t", style="oops")


def test_course_that_does_not_fit_a4_is_rejected(tmp_path):
    big = benchmark.load(benchmark.path_for("v2"))[0]["track"]  # v2のコースは、マット用の大きさで、A4に載らない
    with pytest.raises(ValueError, match="A4"):
        pc.render_a4_pdf(big, tmp_path / "x.pdf", title="t")


def test_fixed_courses_fit_a4_at_real_size():
    area = np.array(pc.PAGE_MM) - 2 * pc.MARGIN_MM
    for course in benchmark.load(benchmark.path_for("v5")):  # v5まで
        _, w, h = pc.course_extent(course["track"])
        assert w <= area[0] and h <= area[1], course["id"]


def test_v6_courses_fit_a3_at_real_size_but_not_a4():
    """v6は、A3横に実寸で収まる（#256）。A4には載らない。"""
    area = np.array(mat.A3_MM) - 2 * mat.A3_MARGIN_MM
    for course in benchmark.load(benchmark.path_for("v6")):
        _, w, h = pc.course_extent(course["track"])
        assert w <= area[0] + 1e-6 and h <= area[1] + 1e-6, course["id"]
        with pytest.raises(ValueError, match="A4"):
            pc.render_a4_pdf(course["track"], "/dev/null", title="t")


def test_fixed_courses_are_centered_on_the_mat_center():
    """A4のページの中心を、マットの中心に置けば、座標が合う。"""
    for course in benchmark.load():
        pts = np.asarray(course["track"].points)
        center = (pts.max(0) + pts.min(0)) / 2.0
        # 生成のあと、最寄りの点に揃えるため、数分の1ユニットずれる。路面の幅（約30）に比べて十分に小さい
        assert center == pytest.approx(mat.MAT_CENTER, abs=0.1), course["id"]


def test_fixed_course_roads_are_a_little_wider_than_toio():
    """道幅は、toio本体（31.8mm）の0.5〜1.8倍。v5の富士・教習所は、A4に収めるため、本体より狭い（#65）。"""
    for course in benchmark.load():
        ratio = course["track"].width * mat.MM_PER_UNIT / mat.CUBE_BODY_MM
        assert 0.5 <= ratio <= 1.8, (course["id"], ratio)


def test_build_all_makes_three_single_page_pdfs_per_fixed_course(tmp_path):
    rows = pc.build_all(tmp_path, version="v5")
    assert len(rows) == 3 * len(benchmark.COURSES_BY_VERSION["v5"])  # A4紙・A4フィルム・A3マット
    for r in rows:
        path = tmp_path / r["file"]
        assert path.stat().st_size > 1000
        _, pages, _ = media_boxes(path)
        assert pages == 1, r["file"]
    assert {r["style"] for r in rows} == {"a4-paper", "a4-film", "a3-mat"}
    assert not list(tmp_path.glob("*1page*")) and not list(tmp_path.glob("*a4-paper*"))  # 旧い複数枚版は出さない


def test_build_all_for_v6_makes_one_a3_pdf_per_course(tmp_path):
    """v6（A3に収まるコース）は、A3横1枚（公式プレイマットの座標どおり）だけを出す（#256）。"""
    rows = pc.build_all(tmp_path)  # 現在の版
    assert benchmark.VERSION == "v6" and len(rows) == len(benchmark.COURSES)
    assert {r["style"] for r in rows} == {"a3"}
    for r in rows:
        _, pages, boxes = media_boxes(tmp_path / r["file"])
        assert pages == 1 and r["file"].endswith("-a3.pdf")
        (w, h), = boxes
        assert (w, h) == pytest.approx([420 / 25.4 * 72, 297 / 25.4 * 72], abs=0.1)  # A3横
    assert not list(tmp_path.glob("*a4*"))


def test_road_note_only_when_narrower_than_toio():
    assert "narrower than toio" in pc.road_warning(20.0)
    assert pc.road_warning(45.0) is None


# ---- 公式プレイマット（A3横）の座標（#41）----
def test_mat_pdf_is_a3_landscape_single_page(tmp_path):
    track = benchmark.load()[0]["track"]
    out = tmp_path / "m.pdf"
    info = pc.render_mat_pdf(track, out, title="t")
    _, pages, boxes = media_boxes(out)
    assert pages == 1
    (w, h), = boxes
    assert (w, h) == pytest.approx([420 / 25.4 * 72, 297 / 25.4 * 72], abs=0.1)  # A3横
    assert info["road_mm"] == pytest.approx(track.width * mat.MM_PER_UNIT)


def test_mat_pdf_rejects_course_outside_the_mat(tmp_path):
    big = benchmark.load(benchmark.path_for("v1"))[0]["track"]  # v1のコースは、マットに載らない
    with pytest.raises(ValueError):
        pc.render_mat_pdf(big, tmp_path / "x.pdf", title="t")
