"""コースを実寸のPDFに書き出す（1枚だけ）。

実機のtoioを走らせるために、コースを紙に印刷する。出力は、どちらも1枚（#47）。

- A4横の「実寸」版（``render_a4_pdf``）: 自宅のプリンター用。実寸（100%）で印刷する。
  コースはA4に収まる大きさ（``CourseConditions(fit_a4=True)``）。ページの中心が、公式プレイマットの中心に当たる
- A3横の「マット」版（``render_mat_pdf``）: 公式プレイマットの座標どおりに、コースを配置する。印刷サービスへの入稿用
  （テンプレートと同じ向き・縮尺。コースは外形から3mm以上内側に収まる）

- 縮尺: 1ユニット = ``mat.MM_PER_UNIT``（約1.38）mm。公式マットのテンプレートから導出した値（実機で測って確かめる: #40）
- 紙（paper）: 路面をグレーで塗る。境界線・スタート位置と向きも描く
- 透明フィルム（film）: 線だけ描く。公式の位置情報マットの上に重ねるためのもの
- 文字は英数字のみ。スマホのPDFビューアーで、フォントが無くても崩れないようにする

位置情報のIDパターンは出力しない。パターンの描き方（ドットの配置）は公開されておらず、
それらしい模様を作ると、実機が位置を読めない（#23・#31・#509）。
家庭用プリンターで印刷して遊ぶ場合は、パターンが印刷済みの開発用プレイマットに、
コースだけを追加印刷する（``style="devmat"``。色はCMYのみで、黒インクを使わない）。

``python -m toio_racer.print_course --all``  # 固定コース5本を ``app/print/`` に出力する
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np

from . import mat
from .simulator.track import Track

MM_PER_UNIT = mat.MM_PER_UNIT  # 公式プレイマットの座標から導出した縮尺
PAGE_MM = mat.A4_MM  # A4 横: (幅, 高さ) = (297, 210)
MARGIN_MM = mat.A4_MARGIN_MM  # 余白（プリンターが印刷できない縁を避ける）
PAD_MM = mat.A4_PAD_MM  # コースの周りの余白
TOIO_WIDTH_MM = mat.CUBE_BODY_MM  # toio本体の幅（公式: 31.8mm）。道幅がこれより狭いと、実機は走れない
PRINT_DIR = Path(__file__).resolve().parents[1] / "app" / "print"


def road_edges(track: Track) -> tuple[np.ndarray, np.ndarray]:
    """路面の左右の境界線（ユニット）。"""
    pts = np.asarray(track.points, dtype=float)
    head = np.array([track.heading_at(i * track.spacing) for i in range(len(pts))])
    normal = np.stack([-np.sin(head), np.cos(head)], axis=1)
    half = track.half_width
    return pts + normal * half, pts - normal * half


def course_extent(track: Track, mm_per_unit: float = MM_PER_UNIT) -> tuple[np.ndarray, float, float]:
    """路面全体の左下（ユニット）と、周りの余白を含む大きさ [mm]。"""
    left, right = road_edges(track)
    allp = np.vstack([left, right])
    lo, hi = allp.min(0), allp.max(0)
    w = (hi[0] - lo[0]) * mm_per_unit + 2 * PAD_MM
    h = (hi[1] - lo[1]) * mm_per_unit + 2 * PAD_MM
    return lo, float(w), float(h)


def road_warning(road_mm: float) -> str | None:
    """道幅が toio 本体より狭いときの注意書き（広ければ ``None``）。

    v5の富士・教習所は、A4に収めるため、わざと本体より狭い。位置情報は車の中心で見るので、走れる。
    """
    if road_mm and road_mm < TOIO_WIDTH_MM:
        return (
            f"Note: road ({road_mm:.0f} mm) is narrower than toio ({TOIO_WIDTH_MM:.0f} mm). "
            "Position is tracked by the center of the toio."
        )
    return None


def render_a4_pdf(track: Track, path: str | Path, *, title: str, style: str = "paper") -> dict:
    """A4横1枚に、実寸（100%）でコースを書き出す。コースがA4に収まらないときは ``ValueError``。

    コースは、ページの中心に置く。公式プレイマットの上では、ページの中心をマットの中心に合わせる。
    """
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas

    if style not in ("paper", "film"):
        raise ValueError("styleは paper か film を指定してください")
    s = MM_PER_UNIT
    lo, cw, ch = course_extent(track, s)
    area_w, area_h = PAGE_MM[0] - 2 * MARGIN_MM, PAGE_MM[1] - 2 * MARGIN_MM
    if cw > area_w + 1e-6 or ch > area_h + 1e-6:
        raise ValueError(
            f"コース（余白込みで {cw:.0f}×{ch:.0f} mm）が、A4横の印刷範囲（{area_w:.0f}×{area_h:.0f} mm）に収まりません。"
            "A4に収まるコース（CourseConditions の fit_a4）を使ってください"
        )
    left, right = road_edges(track)
    center = np.asarray(track.points, dtype=float)
    road_mm = track.width * s
    mid = lo + (np.array([cw, ch]) - 2 * PAD_MM) / s / 2.0  # 路面の外接矩形の中心（ユニット）

    def to_page(p: np.ndarray) -> np.ndarray:
        return (p - mid) * s + np.array(PAGE_MM) / 2.0

    c = canvas.Canvas(str(path), pagesize=(PAGE_MM[0] * mm, PAGE_MM[1] * mm))
    c.setTitle(f"toio course {title}")
    c.saveState()
    c.scale(mm, mm)
    _draw_course(c, track, to_page(center), to_page(left), to_page(right), style, s)
    c.restoreState()
    _draw_page_furniture(c, title, style, road_mm)
    c.showPage()
    c.save()
    return {"width_mm": PAGE_MM[0], "height_mm": PAGE_MM[1], "road_mm": road_mm, "course_mm": (cw - 2 * PAD_MM, ch - 2 * PAD_MM)}


def render_mat_pdf(track: Track, path: str | Path, *, title: str, style: str = "paper", bleed_mm: float = 0.0) -> dict:
    """公式プレイマット（A3横）の座標どおりに、コースを配置したPDFを書き出す。印刷サービスへの入稿用。

    仕上がり（トリム）の左上が、toio座標の (x=98, y=142)。ページには、コース以外（文字・目印）を入れない。
    コースが、外形から3mm以上内側に収まらないときは ``ValueError``。

    ``style="devmat"`` は、パターンが印刷済みの開発用プレイマットへ、家庭用プリンターで
    追加印刷するためのもの。A3横・実寸（420×297mm）で、色はすべてCMYのみ（K=0）にし、
    背景は塗らない。黒インクを使うと、特殊パターンが読めなくなるためである（#509）。

    ``bleed_mm`` が0より大きいときは、仕上がりの外側に、その幅の塗り足しをつけた入稿用のPDFにする
    （グラフィック社の入稿テンプレートは、420×297mmの仕上がりに、3mmの塗り足し＝426×303mm。#173）。
    背景は、塗り足しまで白で塗り、TrimBox（仕上がり）・BleedBox（塗り足しを含む）をPDFに書く。
    """
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas

    if style not in ("paper", "film", "devmat"):
        raise ValueError("styleは paper か film か devmat を指定してください")
    if style == "devmat" and bleed_mm:
        raise ValueError("devmat（開発用マット用）は、塗り足しなしの実寸で印刷します")
    w, h = mat.MAT_PAGE_MM
    s = mat.MM_PER_UNIT
    left, right = road_edges(track)
    for p in np.vstack([left, right]):
        if not mat.in_mat(p[0], p[1], margin=3.0 / s):
            raise ValueError(
                "コースが、公式プレイマットの範囲（外形の3mm内側）に収まりません。"
                "マットに収まるコース（CourseConditions の fit_mat）を使ってください"
            )

    def to_page(p: np.ndarray) -> np.ndarray:
        x = (p[:, 0] - mat.MAT_X[0]) * s
        y_top = (mat.MAT_Y[1] - p[:, 1]) * s  # シミュレーターのy（上向き）→ ページの上からの距離
        return np.column_stack([x, h - y_top])

    b = float(bleed_mm)
    if b < 0:
        raise ValueError("bleed_mm は0以上にしてください")
    pw, ph = w + 2 * b, h + 2 * b
    c = canvas.Canvas(str(path), pagesize=(pw * mm, ph * mm))
    c.setTitle(f"toio mat {title}")
    if b > 0:
        c.setTrimBox((b * mm, b * mm, (b + w) * mm, (b + h) * mm))  # 仕上がり（ここが、toio座標の範囲）
        c.setArtBox((b * mm, b * mm, (b + w) * mm, (b + h) * mm))
        c.setBleedBox((0, 0, pw * mm, ph * mm))  # 塗り足しを含む
    c.scale(mm, mm)
    if b > 0:  # 塗り足しまで、背景を塗る。文字・目印は入れない（入稿時に、不要なものは削除する決まり）
        c.setFillColorRGB(1, 1, 1)
        c.rect(0, 0, pw, ph, stroke=0, fill=1)
    c.translate(b, b)
    _draw_course(c, track, to_page(np.asarray(track.points, dtype=float)), to_page(left), to_page(right), style, s)
    c.showPage()
    c.save()
    return {"width_mm": pw, "height_mm": ph, "trim_mm": (w, h), "bleed_mm": b, "road_mm": track.width * s}


def _poly(c, pts: np.ndarray, closed: bool):
    p = c.beginPath()
    p.moveTo(*pts[0])
    for x, y in pts[1:]:
        p.lineTo(x, y)
    if closed:
        p.close()
    return p


CURB_UNITS = 1.3  # 縁石（赤白の破線）の太さ[ユニット]
CURB_DASH_UNITS = 3.5  # 破線の長さ[ユニット]


def _curb(c, pts: np.ndarray, closed: bool, track: Track, style: str, s: float) -> None:
    """縁に、赤白の破線（縁石）を描く。紙は赤い線の上に白い破線を重ねる。フィルムは、赤い破線だけ（隙間は透明）。"""
    dash = CURB_DASH_UNITS * s
    c.setLineWidth(CURB_UNITS * s)
    c.setLineCap(0)
    if style == "devmat":  # 赤い破線だけ。隙間は、マットの紙の白が見える（白インクは無い）
        c.setStrokeColorCMYK(0, 0.88, 0.88, 0)
        c.setDash(dash, dash)
        c.drawPath(_poly(c, pts, closed), stroke=1, fill=0)
    elif style == "paper":
        c.setStrokeColorRGB(0.85, 0.10, 0.10)
        c.setDash()
        c.drawPath(_poly(c, pts, closed), stroke=1, fill=0)
        c.setStrokeGray(1.0)
        c.setDash(dash, dash)
        c.drawPath(_poly(c, pts, closed), stroke=1, fill=0)
    else:
        c.setStrokeColorRGB(0.85, 0.10, 0.10)
        c.setDash(dash, dash)
        c.drawPath(_poly(c, pts, closed), stroke=1, fill=0)
    c.setDash()


def _checkered_start(c, center, left, right, style: str, s: float, width: float) -> None:
    """スタート線: 路面を横切る、チェッカー（2列）。フィルムは、黒いマスだけ。"""
    d = center[1] - center[0]
    d = d / np.linalg.norm(d)
    nrm = np.array([-d[1], d[0]])
    cells = 8
    cell = width / cells * s
    o = center[0]
    for j in (-1, 0):
        for i in range(cells):
            black = (i + j) % 2 == 0
            if not black and style != "paper":
                continue  # フィルム・開発用マットでは、白いマスは紙の白のまま
            if style == "devmat":  # 黒の代わりに、CMYを重ねた濃い色（Kは使わない）
                c.setFillColorCMYK(1, 1, 1, 0)
            else:
                c.setFillGray(0.05 if black else 1.0)
            p0 = o + nrm * ((i - cells / 2) * cell) + d * (j * cell)
            q = c.beginPath()
            q.moveTo(*p0)
            q.lineTo(*(p0 + nrm * cell))
            q.lineTo(*(p0 + nrm * cell + d * cell))
            q.lineTo(*(p0 + d * cell))
            q.close()
            c.drawPath(q, stroke=0, fill=1)


def _draw_course(c, track: Track, center, left, right, style: str, s: float) -> None:
    c.setLineJoin(1)
    c.setLineCap(0)
    if style in ("paper", "devmat"):
        if style == "devmat":  # グレーの代わりに、CMYを同量重ねる（Kは使わない）
            c.setStrokeColorCMYK(0.25, 0.25, 0.25, 0)
        else:
            c.setStrokeGray(0.75)  # サーキットのグレー（#bfc1c1）
        c.setLineWidth(track.width * s)
        c.drawPath(_poly(c, center, track.closed), stroke=1, fill=0)
        if style == "devmat":  # 白い破線は印刷できないので、黄色の破線にする
            c.setStrokeColorCMYK(0, 0.15, 0.85, 0)
        else:
            c.setStrokeGray(1.0)  # 白い破線の中央線
        c.setLineWidth(max(0.6, 0.45 * s))
        c.setDash(3.2 * s * 1.4, 3.2 * s * 1.8)
        c.drawPath(_poly(c, center, track.closed), stroke=1, fill=0)
        c.setDash()
    else:  # フィルム: 路面は塗らず、縁を細い黒線で描く（公式マットに重ねる）
        c.setStrokeGray(0.0)
        c.setLineWidth(0.7)
        c.drawPath(_poly(c, left, track.closed), stroke=1, fill=0)
        c.drawPath(_poly(c, right, track.closed), stroke=1, fill=0)
    _curb(c, left, track.closed, track, style, s)
    _curb(c, right, track.closed, track, style, s)
    _checkered_start(c, center, left, right, style, s, track.width)
    # 進む向きの矢印
    d = center[1] - center[0]
    d = d / np.linalg.norm(d)
    nrm = np.array([-d[1], d[0]])
    base = center[0] + d * 20 * s
    tip = base + d * 12 * s
    w = 7 * s
    if style == "devmat":
        c.setFillColorCMYK(0.9, 0.65, 0, 0)
    else:
        c.setFillColorRGB(0.10, 0.35, 0.85)
    tri = c.beginPath()
    tri.moveTo(*tip)
    tri.lineTo(*(base + nrm * w))
    tri.lineTo(*(base - nrm * w))
    tri.close()
    c.drawPath(tri, stroke=0, fill=1)
    if style == "devmat":
        c.setStrokeColorCMYK(0.9, 0.65, 0, 0)
    else:
        c.setStrokeColorRGB(0.10, 0.35, 0.85)
    c.setLineWidth(1.0)
    c.line(*(center[0] + d * 6 * s), *base)
    if style == "devmat":
        c.setStrokeColorCMYK(1, 1, 1, 0)
    else:
        c.setStrokeGray(0.0)


def _draw_page_furniture(c, title: str, style: str, road_mm: float) -> None:
    from reportlab.lib.units import mm

    m = MARGIN_MM
    area_w, area_h = PAGE_MM[0] - 2 * m, PAGE_MM[1] - 2 * m
    c.setStrokeGray(0.45)
    c.setLineWidth(0.25)
    tick = 5  # 四隅の目印
    for x in (m, m + area_w):
        for y in (m, m + area_h):
            sx = -1 if x == m else 1
            sy = -1 if y == m else 1
            c.line(x * mm, y * mm, (x + sx * tick) * mm, y * mm)
            c.line(x * mm, y * mm, x * mm, (y + sy * tick) * mm)
    c.setFillGray(0.2)
    c.setFont("Helvetica", 7)
    c.drawString(
        (m + 8) * mm, (m - 6) * mm,
        f"{title}  [{style}]  A4, 1:1 (print at 100%, no scaling)  1 unit = {MM_PER_UNIT:.2f} mm  road {road_mm:.0f} mm",
    )
    c.drawString(
        (m + 8) * mm, (m - 9.5) * mm,
        "On the official A3 mat: put the page center on the mat center. No Position ID pattern is printed here.",
    )
    warning = road_warning(road_mm)
    if warning:
        c.setFillGray(0.35)
        c.setFont("Helvetica", 7)
        c.drawString((m + 8) * mm, (m + area_h + 3.5) * mm, warning)
    # 縮尺の確認用の物差し（100mm）。印刷が縮小されていないか確かめる
    x0, y0 = m + area_w - 100, m - 7
    c.setStrokeGray(0.0)
    c.setLineWidth(0.6)
    c.line(x0 * mm, y0 * mm, (x0 + 100) * mm, y0 * mm)
    for k in range(0, 101, 10):
        c.line((x0 + k) * mm, y0 * mm, (x0 + k) * mm, (y0 + (3 if k % 50 == 0 else 1.8)) * mm)
    c.setFillGray(0.2)
    c.setFont("Helvetica", 7)
    c.drawString((x0 + 30) * mm, (y0 - 3.2) * mm, "100 mm")


def build_all(out_dir: Path | None = None, version: str | None = None) -> list[dict]:
    """固定コース（現在の版）を、``out_dir`` に出力する。

    - v5以前（A4に収まるコース）: 1コースあたり、A4（紙・フィルム）とA3マットの3ファイル
    - v6（A3に収まるコース。#256）: 1コースあたり、A3横1枚（``<コース>-a3.pdf``。公式プレイマットの座標どおり。印刷サービスへの入稿用。
      仕上がり420×297mmの外側に塗り足し3mm＝426×303mm。#173）

    ``version`` を省略すると、現在の版。``out_dir`` を省略すると、``app/print/<版>/``（例: ``app/print/v6/``）。v4以前は、``app/print/`` の直下に残る。
    """
    from . import benchmark

    version = version or benchmark.VERSION
    out_dir = Path(out_dir) if out_dir is not None else PRINT_DIR / version
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for course in benchmark.load(benchmark.path_for(version)):
        track = course["track"]
        if course.get("page") == "a3":  # A3に収まるコース。A4のPDFは作れない（収まらない）
            name = f"{course['id']}-a3.pdf"
            info = render_mat_pdf(track, out_dir / name, title=course["id"], bleed_mm=mat.A3_BLEED_MM)  # 入稿テンプレートに合わせる（#173）
            rows.append({"course": course["id"], "style": "a3", "file": name, "road_mm": info["road_mm"]})
            name = f"{course['id']}-a3-devmat.pdf"  # 開発用マットへ家庭用プリンターで追加印刷する用（#509）
            info = render_mat_pdf(track, out_dir / name, title=course["id"], style="devmat")
            rows.append({"course": course["id"], "style": "a3-devmat", "file": name, "road_mm": info["road_mm"]})
            continue
        for style in ("paper", "film"):
            name = f"{course['id']}-a4{'' if style == 'paper' else '-film'}.pdf"
            try:
                info = render_a4_pdf(track, out_dir / name, title=course["id"], style=style)
            except ValueError:  # A4に載らない（v1・v2のコース）。印刷は出さない
                break
            rows.append({"course": course["id"], "style": f"a4-{style}", "file": name, "road_mm": info["road_mm"]})
        name = f"{course['id']}-a3-mat.pdf"
        try:
            info = render_mat_pdf(track, out_dir / name, title=course["id"])
        except ValueError:  # マットに載らない（v1のコース）。A3版は出さない
            continue
        rows.append({"course": course["id"], "style": "a3-mat", "file": name, "road_mm": info["road_mm"]})
    return rows


def build_collection(out_dir: Path | None = None) -> list[dict]:
    """コース集（国内のカートコース。#63）を、A3横1枚の印刷用PDF（``<コース>-a3.pdf``）にして、``out_dir``（既定は ``app/print/collection/``）に出力する。

    固定コースのv6・v7と同じ作り方（公式プレイマットの座標どおり。塗り足し3mm）。
    """
    from .simulator import kart_courses

    out_dir = Path(out_dir) if out_dir is not None else PRINT_DIR / "collection"
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for course in kart_courses.KART_COURSES:
        track = kart_courses.build_track(course)
        name = f"{course.id}-a3.pdf"
        info = render_mat_pdf(track, out_dir / name, title=course.id, bleed_mm=mat.A3_BLEED_MM)
        rows.append({"course": course.id, "style": "a3", "file": name, "road_mm": info["road_mm"]})
        name = f"{course.id}-a3-devmat.pdf"  # 開発用マットへ家庭用プリンターで追加印刷する用（#509）
        info = render_mat_pdf(track, out_dir / name, title=course.id, style="devmat")
        rows.append({"course": course.id, "style": "a3-devmat", "file": name, "road_mm": info["road_mm"]})
    return rows


def build_devmat_pdfs(fixed_dir: Path | None = None, collection_dir: Path | None = None) -> list[dict]:
    """開発用マット用PDF（``<コース>-a3-devmat.pdf``）だけを、配布場所へ出力する（#509）。

    対象は、固定コースの現在の版と、コース集（``app/print/collection/``）。
    現在の版（v9）はv8と同じコースの形なので、入稿用PDFと同じく ``app/print/v8/`` に置く
    （画面側の ``printDir`` の対応と揃える）。
    入稿用PDFは作り直さない。生成したPDFはバイナリのため、配布するには、コードの変更と同じPRへ
    ファイル自体を含める（snapshot pushでは提出できない）。
    """
    from . import benchmark
    from .simulator import kart_courses

    # v9はv8、v7はv6と同じコースの形。画面のprintDirと同じ対応で、既にあるフォルダへ置く
    dir_name = {"v9": "v8", "v7": "v6"}.get(benchmark.VERSION, benchmark.VERSION)
    fixed_dir = Path(fixed_dir) if fixed_dir is not None else PRINT_DIR / dir_name
    collection_dir = Path(collection_dir) if collection_dir is not None else PRINT_DIR / "collection"
    rows = []
    for course in benchmark.load():
        if course.get("page") != "a3":
            continue
        fixed_dir.mkdir(parents=True, exist_ok=True)
        name = f"{course['id']}-a3-devmat.pdf"
        info = render_mat_pdf(course["track"], fixed_dir / name, title=course["id"], style="devmat")
        rows.append({"course": course["id"], "style": "a3-devmat", "file": f"{dir_name}/{name}", "road_mm": info["road_mm"]})
    for course in kart_courses.KART_COURSES:
        collection_dir.mkdir(parents=True, exist_ok=True)
        name = f"{course.id}-a3-devmat.pdf"
        info = render_mat_pdf(kart_courses.build_track(course), collection_dir / name, title=course.id, style="devmat")
        rows.append({"course": course.id, "style": "a3-devmat", "file": f"collection/{name}", "road_mm": info["road_mm"]})
    return rows


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--all", action="store_true", help="固定コースを app/print/ に出力する（A4とA3マット）")
    p.add_argument("--collection", action="store_true", help="コース集を app/print/collection/ に出力する（A3横1枚）")
    p.add_argument("--devmat", action="store_true", help="開発用マット用PDFだけを、現在の版とコース集の配布場所へ出力する（#509）")
    p.add_argument("--seed", type=int, help="このシードで、A4に収まるコースを生成して出力する")
    p.add_argument("--style", choices=["paper", "film", "devmat"], default="paper", help="devmatは開発用マット用（--matと使う）")
    p.add_argument("--mat", action="store_true", help="A3横・公式プレイマットの座標どおりに配置する（--seed と使う）")
    p.add_argument("--out", default="course.pdf")
    args = p.parse_args(argv)
    if args.devmat:
        for r in build_devmat_pdfs():
            print(f"{r['file']}  道幅 {r['road_mm']:.1f}mm")
        return
    if args.collection:
        for r in build_collection():
            print(f"{r['file']}  道幅 {r['road_mm']:.1f}mm")
        return
    if args.all:
        for r in build_all():
            print(r["file"])
    elif args.seed is not None:
        from .simulator.generator import CourseConditions, generate_track

        track = generate_track(args.seed, conditions=CourseConditions(width=(30.0, 38.0), fit_a4=True))
        if args.style == "devmat" and not args.mat:
            p.error("devmat（開発用マット用）は --mat と一緒に指定してください")
        if args.mat:
            render_mat_pdf(track, args.out, title=f"seed-{args.seed}", style=args.style)
            print(args.out, "A3横 1枚（マット座標）")
        else:
            render_a4_pdf(track, args.out, title=f"seed-{args.seed}", style=args.style)
            print(args.out, "A4横 1枚（実寸）")
    else:
        p.error("--all か --collection か --devmat か --seed を指定してください")


if __name__ == "__main__":
    main()
