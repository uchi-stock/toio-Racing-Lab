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


def page_content(path) -> str:
    """PDFの1ページ目の描画命令（圧縮を展開したもの）。"""
    import base64
    import zlib

    raw = re.search(rb"stream\r?\n(.*?)endstream", path.read_bytes(), re.S).group(1).strip()
    return zlib.decompress(base64.a85decode(raw, adobe=raw.endswith(b"~>"))).decode("latin-1")


def page_box(path, name):
    """PDFの用紙の枠（TrimBox・BleedBox など）の4つの数字（pt）。"""
    data = path.read_bytes().decode("latin-1")
    m = re.search(rf"/{name} \[ ?([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ?\]", data)
    return tuple(float(x) for x in m.groups()) if m else None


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
        # 生成のあと、最寄りの点に揃えるため、数分の1ユニットずれる。路面の幅（約30）に比べて十分に小さい。
        # 鈴鹿サーキット（v8。コース集と同じ形）は、約0.14ユニット（約0.2mm）
        assert center == pytest.approx(mat.MAT_CENTER, abs=0.2), course["id"]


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


@pytest.mark.parametrize("version", ["v6", "v7", "v8"])
def test_build_all_for_a3_versions_makes_one_a3_pdf_per_course(tmp_path, version):
    """v6・v7（A3に収まるコース）は、A3横1枚（公式プレイマットの座標どおり）だけを出す（#256・#184）。v7は、v6と同じコース。v8は、教習所の代わりに鈴鹿（#339）。"""
    rows = pc.build_all(tmp_path, version)
    courses = [c[0] for c in benchmark.COURSES_BY_VERSION[version]]
    assert [r["course"] for r in rows] == [c for c in courses for _ in range(2)]  # 入稿用と開発用マット用
    assert {r["style"] for r in rows} == {"a3", "a3-devmat"}
    for r in rows:
        _, pages, boxes = media_boxes(tmp_path / r["file"])
        assert pages == 1 and r["file"].endswith("-a3.pdf") or r["file"].endswith("-a3-devmat.pdf")
        (w, h), = boxes
        if r["style"] == "a3-devmat":  # 開発用マット用は、塗り足しなしの実寸（#509）
            assert (w, h) == pytest.approx([420 / 25.4 * 72, 297 / 25.4 * 72], abs=0.1)
            continue
        # 仕上がり420×297mmの外側に、塗り足し3mm＝426×303mm（グラフィック社の入稿テンプレートと同じ。#173）
        assert (w, h) == pytest.approx([426 / 25.4 * 72, 303 / 25.4 * 72], abs=0.1)
        inset = 3 / 25.4 * 72
        assert page_box(tmp_path / r["file"], "TrimBox") == pytest.approx((inset, inset, w - inset, h - inset), abs=0.01)
        assert page_box(tmp_path / r["file"], "BleedBox") == pytest.approx((0, 0, w, h), abs=0.01)
    assert not list(tmp_path.glob("*a4*"))


def test_mat_pdf_bleed_keeps_the_course_at_the_same_place_inside_the_trim(tmp_path):
    """塗り足しをつけても、仕上がり（トリム）の中での、コースの位置は変わらない（toio座標が、ずれない）。"""
    track = benchmark.load(benchmark.path_for("v6"))[0]["track"]
    plain, bled = tmp_path / "p.pdf", tmp_path / "b.pdf"
    a = pc.render_mat_pdf(track, plain, title="t")
    b = pc.render_mat_pdf(track, bled, title="t", bleed_mm=3.0)
    assert (a["width_mm"], a["height_mm"]) == (420.0, 297.0) and page_box(plain, "TrimBox") is None
    assert (b["width_mm"], b["height_mm"]) == (426.0, 303.0) and b["trim_mm"] == (420.0, 297.0) and b["bleed_mm"] == 3.0
    assert a["road_mm"] == b["road_mm"]
    # 塗り足しの有無で、描くものは同じ。違うのは、背景の塗り（塗り足しまで白）と、3mmの移動だけ
    pa, pb = page_content(plain), page_content(bled)
    assert "n 0 0 426 303 re f*" in pb and " re f*" not in pa  # 塗り足しまで、白で塗る
    assert "1 0 0 1 3 3 cm" in pb and "1 0 0 1 3 3 cm" not in pa  # 仕上がりの左上の位置が、3mm内側になる
    assert pa[pa.index("1 j"):] == pb[pb.index("1 j"):]  # コースの描画そのものは、1文字も違わない（座標がずれない）


def test_negative_bleed_is_rejected(tmp_path):
    track = benchmark.load(benchmark.path_for("v6"))[0]["track"]
    with pytest.raises(ValueError, match="bleed"):
        pc.render_mat_pdf(track, tmp_path / "x.pdf", title="t", bleed_mm=-1.0)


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


def test_collection_pdf_is_one_a3_page_with_bleed(tmp_path):
    # コース集（#63）は、固定コースのv6・v7と同じ、A3横1枚（塗り足し3mm）
    rows = pc.build_collection(tmp_path)
    assert [r["file"] for r in rows] == [
        "suzuka-south-a3.pdf", "suzuka-south-a3-devmat.pdf",
        "suzuka-circuit-a3.pdf", "suzuka-circuit-a3-devmat.pdf",
        "tsukuba-circuit-a3.pdf", "tsukuba-circuit-a3-devmat.pdf",
        "mobility-resort-motegi-a3.pdf", "mobility-resort-motegi-a3-devmat.pdf",
    ]
    pt = 72 / 25.4
    for row in rows:
        _, pages, boxes = media_boxes(tmp_path / row["file"])
        assert pages == 1
        w, h = boxes[0]
        size = (420, 297) if row["style"] == "a3-devmat" else (426, 303)  # 開発用マット用は実寸、入稿用は塗り足し3mm
        assert (round(w / pt), round(h / pt)) == size
        assert row["road_mm"] >= 32  # toio本体（31.8mm）より広い


def test_build_devmat_pdfs_makes_only_devmat_files(tmp_path):
    """配布用の生成（#509）は、開発用マット用だけを作り、入稿用PDFを作り直さない。

    現在の版v9はv8と同じコースの形なので、配布場所は画面のprintDirどおりv8のフォルダ。
    """
    fixed, collection = tmp_path / "v8", tmp_path / "collection"
    rows = pc.build_devmat_pdfs(fixed, collection)
    assert [r["file"] for r in rows] == [
        "v8/oval-a3-devmat.pdf", "v8/fuji-a3-devmat.pdf", "v8/suzuka-circuit-a3-devmat.pdf",
        "collection/suzuka-south-a3-devmat.pdf", "collection/suzuka-circuit-a3-devmat.pdf",
        "collection/tsukuba-circuit-a3-devmat.pdf", "collection/mobility-resort-motegi-a3-devmat.pdf",
    ]
    assert sorted(p.name for p in fixed.iterdir()) == ["fuji-a3-devmat.pdf", "oval-a3-devmat.pdf", "suzuka-circuit-a3-devmat.pdf"]
    assert sorted(p.name for p in collection.iterdir()) == [
        "mobility-resort-motegi-a3-devmat.pdf", "suzuka-circuit-a3-devmat.pdf",
        "suzuka-south-a3-devmat.pdf", "tsukuba-circuit-a3-devmat.pdf",
    ]


def test_distributed_devmat_pdfs_exist():
    """情報画面からリンクする開発用マット用PDFが、配布場所にある（#509）。

    PDFはバイナリのため、リンクの変更だけを先にマージすると、リンク先が無い状態になる。
    生成（``python -m toio_racer.print_course --devmat``）したファイルを、同じPRへ含める。
    """
    for rel in [
        "v8/oval-a3-devmat.pdf", "v8/fuji-a3-devmat.pdf", "v8/suzuka-circuit-a3-devmat.pdf",
        "collection/suzuka-south-a3-devmat.pdf", "collection/suzuka-circuit-a3-devmat.pdf",
        "collection/tsukuba-circuit-a3-devmat.pdf", "collection/mobility-resort-motegi-a3-devmat.pdf",
    ]:
        path = pc.PRINT_DIR / rel
        assert path.is_file() and path.stat().st_size > 1000, f"{rel} が無い。--devmat で生成して、同じPRへ含める"
        _, pages, boxes = media_boxes(path)
        assert pages == 1, rel
        (w, h), = boxes
        assert (w, h) == pytest.approx([420 / 25.4 * 72, 297 / 25.4 * 72], abs=0.1), rel


def test_devmat_pdf_uses_cmy_only_without_black(tmp_path):
    """開発用マット用（#509）は、色がすべてCMYのみ（K=0）で、グレー・RGB指定が無い。

    黒インクで印刷すると、開発用マットに印刷済みの特殊パターンが読めなくなるため。
    """
    track = benchmark.load()[0]["track"]
    out = tmp_path / "devmat.pdf"
    info = pc.render_mat_pdf(track, out, title="t", style="devmat")
    assert (info["width_mm"], info["height_mm"]) == (420.0, 297.0)  # A3横・実寸（塗り足しなし）
    content = page_content(out)
    cmyk = re.findall(r"([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) [kK]\b", content)
    assert cmyk, "CMYKの色指定がある"
    assert all(float(k) == 0 for *_cmy, k in cmyk), "K（黒）は使わない"
    assert not re.search(r"[\d.]+ [gG]\b", content), "グレー指定は無い"
    assert not re.search(r"[\d.]+ [\d.]+ [\d.]+ (?:rg|RG)\b", content), "RGB指定は無い"
    with pytest.raises(ValueError, match="devmat"):
        pc.render_mat_pdf(track, tmp_path / "x.pdf", title="t", style="devmat", bleed_mm=3.0)
