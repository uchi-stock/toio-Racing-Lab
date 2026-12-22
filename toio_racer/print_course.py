"""コースを実寸のPDFに書き出す。

実機のtoioを走らせるために、コースを紙に印刷する。2種類の出力がある。

- A3横の「マット」版（``render_mat_pdf``）: 公式プレイマットの座標どおりに、コースを配置する。印刷サービスへの入稿用
  （テンプレートと同じ向き・縮尺。コースは外形から3mm以上内側に収まる）
- A4の貼り合わせ版（``render_pdf``）: 自宅のプリンター用。コースがA4に収まらないときは、A4を何枚かに分けて出力する。
  印刷して、重なり部分（10mm）を合わせて貼り合わせる。マット上の置き場所は、各ページの上の余白に書く。
  ``fit_one_page`` で、A4 1枚に縮小することもできる（縮小すると、道幅が toio より狭くなることがある）

- 縮尺: 1ユニット = ``mat.MM_PER_UNIT``（約1.38）mm。公式マットのテンプレートから導出した値（実機で測って確かめる: #40）
- 紙（paper）: 路面をグレーで塗る。境界線・スタート位置と向きも描く
- 透明フィルム（film）: 線だけ描く。公式の位置情報マットの上に重ねるためのもの
- 文字は英数字のみ。スマホのPDFビューアーで、フォントが無くても崩れないようにする

位置情報のIDパターンは出力しない。パターンの仕様は公開資料で確認できていないため、
それらしい模様を作ると、実機が位置を読めない（#23）。

``python -m toio_racer.print_course --all``  # 固定コース5本を ``app/print/`` に出力する
"""

from __future__ import annotations

import argparse
import math
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from . import mat
from .simulator.track import Track

MM_PER_UNIT = mat.MM_PER_UNIT  # 公式プレイマットの座標から導出した縮尺
PAGE_MM = (210.0, 297.0)  # A4 縦
MARGIN_MM = 10.0  # 余白（プリンターが印刷できない縁を避ける）
OVERLAP_MM = 10.0  # 貼り合わせ用の重なり
PAD_MM = 5.0  # コースの周りの余白
TOIO_WIDTH_MM = 32.0  # toio本体の幅（約32mm）。道幅がこれより狭いと、実機は走れない
PRINT_DIR = Path(__file__).resolve().parents[1] / "app" / "print"


@dataclass(frozen=True)
class TilePlan:
    cols: int
    rows: int
    landscape: bool
    page_w: float
    page_h: float
    area_w: float  # 1枚の印刷範囲（余白を除く）
    area_h: float
    course_w: float  # コース全体の大きさ（周りの余白を含む）[mm]
    course_h: float
    scale: float = MM_PER_UNIT  # 1ユニットあたりのmm
    road_mm: float = 0.0  # 出力した道幅 [mm]
    mat_left_mm: float | None = None  # マット上の、コースの枠の左端（マットの左端から）[mm]。実寸のときだけ
    mat_top_mm: float | None = None  # 同、上端（マットの上端から）[mm]

    @property
    def pages(self) -> int:
        return self.cols * self.rows


def _tiles(length: float, area: float) -> int:
    return 1 if length <= area else math.ceil((length - OVERLAP_MM) / (area - OVERLAP_MM))


def plan_tiles(course_w: float, course_h: float, scale: float = MM_PER_UNIT, road_mm: float = 0.0) -> TilePlan:
    """紙の向きを選び、必要な枚数が少ない方を採用する（同じなら縦）。"""
    best = None
    for landscape in (False, True):
        pw, ph = PAGE_MM[::-1] if landscape else PAGE_MM
        aw, ah = pw - 2 * MARGIN_MM, ph - 2 * MARGIN_MM
        plan = TilePlan(
            _tiles(course_w, aw), _tiles(course_h, ah), landscape, pw, ph, aw, ah, course_w, course_h, scale, road_mm
        )
        if best is None or plan.pages < best.pages:
            best = plan
    return best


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


def render_mat_pdf(track: Track, path: str | Path, *, title: str, style: str = "paper") -> dict:
    """公式プレイマット（A3横）の座標どおりに、コースを配置したPDFを書き出す。印刷サービスへの入稿用。

    ページの左上が、toio座標の (x=98, y=142)。ページには、コース以外（文字・目印）を入れない。
    コースが、外形から3mm以上内側に収まらないときは ``ValueError``。
    """
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas

    if style not in ("paper", "film"):
        raise ValueError("styleは paper か film を指定してください")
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

    c = canvas.Canvas(str(path), pagesize=(w * mm, h * mm))
    c.setTitle(f"toio mat {title}")
    c.scale(mm, mm)
    _draw_course(c, track, to_page(np.asarray(track.points, dtype=float)), to_page(left), to_page(right), style, s)
    c.showPage()
    c.save()
    return {"width_mm": w, "height_mm": h, "road_mm": track.width * s}


def road_warning(plan: TilePlan) -> str | None:
    """道幅が toio 本体より狭いときの警告文（走れる幅なら ``None``）。"""
    if plan.road_mm and plan.road_mm < TOIO_WIDTH_MM:
        return (
            f"WARNING: road ({plan.road_mm:.0f} mm) is narrower than toio ({TOIO_WIDTH_MM:.0f} mm). "
            "For checking the shape only."
        )
    return None


def fit_scale(track: Track) -> float:
    """A4 1枚に収まる、1ユニットあたりのmm（既に収まるときは、実寸の ``MM_PER_UNIT``）。"""
    lo, w_mm, h_mm = course_extent(track, 1.0)
    wu, hu = w_mm - 2 * PAD_MM, h_mm - 2 * PAD_MM  # ユニット単位の路面の大きさ
    best = 0.0
    for pw, ph in (PAGE_MM, PAGE_MM[::-1]):
        aw, ah = pw - 2 * MARGIN_MM - 2 * PAD_MM, ph - 2 * MARGIN_MM - 2 * PAD_MM
        best = max(best, min(aw / wu, ah / hu))
    return min(best, MM_PER_UNIT)


def render_pdf(
    track: Track,
    path: str | Path,
    *,
    title: str,
    style: str = "paper",
    mm_per_unit: float = MM_PER_UNIT,
    fit_one_page: bool = False,
) -> TilePlan:
    """コースをPDFに書き出す。戻り値は、枚数などの割り付け。

    ``fit_one_page=True`` のときは、A4 1枚に収まるまで縮小する（縮小すると、道幅が toio より狭くなることがある）。
    """
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas

    if style not in ("paper", "film"):
        raise ValueError("styleは paper か film を指定してください")
    if fit_one_page:
        mm_per_unit = fit_scale(track)
    lo, cw, ch = course_extent(track, mm_per_unit)
    plan = plan_tiles(cw, ch, mm_per_unit, track.width * mm_per_unit)
    if abs(mm_per_unit - MM_PER_UNIT) < 1e-9:  # 実寸のときは、マット上の置き場所を、ページに書く
        hi_y = lo[1] + (ch - 2 * PAD_MM) / mm_per_unit
        plan = replace(
            plan,
            mat_left_mm=(lo[0] - mat.MAT_X[0]) * MM_PER_UNIT - PAD_MM,
            mat_top_mm=(mat.MAT_Y[1] - hi_y) * MM_PER_UNIT - PAD_MM,
        )
    left, right = road_edges(track)
    center = np.asarray(track.points, dtype=float)
    s = mm_per_unit

    def to_mm(p: np.ndarray) -> np.ndarray:
        return (p - lo) * s + PAD_MM  # コース左下の周りを PAD_MM あけた座標

    step_x = plan.area_w - OVERLAP_MM
    step_y = plan.area_h - OVERLAP_MM
    c = canvas.Canvas(str(path), pagesize=(plan.page_w * mm, plan.page_h * mm))
    c.setTitle(f"toio course {title}")
    n = 0
    # 上の行から順に出力する（左上が1枚目）
    for row in range(plan.rows):
        for col in range(plan.cols):
            n += 1
            # この枚数が受け持つ、コース座標（mm）の範囲の左下
            ox = col * step_x
            top = plan.course_h - row * step_y  # 範囲の上端
            oy = top - plan.area_h
            c.saveState()
            p = c.beginPath()
            p.rect(MARGIN_MM * mm, MARGIN_MM * mm, plan.area_w * mm, plan.area_h * mm)
            c.clipPath(p, stroke=0, fill=0)
            c.translate((MARGIN_MM - ox) * mm, (MARGIN_MM - oy) * mm)
            c.scale(mm, mm)
            _draw_course(c, track, to_mm(center), to_mm(left), to_mm(right), style, s)
            c.restoreState()
            _draw_page_furniture(c, plan, title, style, s, n, row, col)
            c.showPage()
    c.save()
    return plan


def _poly(c, pts: np.ndarray, closed: bool):
    p = c.beginPath()
    p.moveTo(*pts[0])
    for x, y in pts[1:]:
        p.lineTo(x, y)
    if closed:
        p.close()
    return p


def _draw_course(c, track: Track, center, left, right, style: str, s: float) -> None:
    c.setLineJoin(1)
    c.setLineCap(0)
    if style == "paper":
        c.setStrokeGray(0.82)
        c.setLineWidth(track.width * s)
        c.drawPath(_poly(c, center, track.closed), stroke=1, fill=0)
    c.setStrokeGray(0.0)
    c.setLineWidth(0.7)
    c.drawPath(_poly(c, left, track.closed), stroke=1, fill=0)
    c.drawPath(_poly(c, right, track.closed), stroke=1, fill=0)
    # スタート: 路面を横切る線と、進む向きの矢印
    a, b = left[0], right[0]
    c.setLineWidth(1.6)
    c.line(a[0], a[1], b[0], b[1])
    d = center[1] - center[0]
    d = d / np.linalg.norm(d)
    nrm = np.array([-d[1], d[0]])
    base = center[0] + d * 14 * s
    tip = base + d * 12 * s
    w = 7 * s
    c.setFillGray(0.0)
    tri = c.beginPath()
    tri.moveTo(*tip)
    tri.lineTo(*(base + nrm * w))
    tri.lineTo(*(base - nrm * w))
    tri.close()
    c.drawPath(tri, stroke=0, fill=1)
    c.setLineWidth(1.0)
    c.line(*center[0], *base)


def _draw_page_furniture(c, plan: TilePlan, title: str, style: str, s: float, n: int, row: int, col: int):
    from reportlab.lib.units import mm

    m = MARGIN_MM
    c.setStrokeGray(0.45)
    c.setLineWidth(0.25)
    # 四隅の目印（貼り合わせの位置合わせ）
    tick = 5
    for x in (m, m + plan.area_w):
        for y in (m, m + plan.area_h):
            sx = -1 if x == m else 1
            sy = -1 if y == m else 1
            c.line((x - sx * 0) * mm, y * mm, (x + sx * tick) * mm, y * mm)
            c.line(x * mm, (y - sy * 0) * mm, x * mm, (y + sy * tick) * mm)
    c.setFillGray(0.2)
    c.setFont("Helvetica", 7)
    scale_text = (
        "1:1" if abs(s - MM_PER_UNIT) < 1e-9 else f"reduced to {s / MM_PER_UNIT * 100:.0f}%"
    )
    label = (
        f"{title}  [{style}]  page {n}/{plan.pages} (row {row + 1}, col {col + 1})  "
        f"{scale_text}  1 unit = {s:.2f} mm  road {plan.road_mm:.0f} mm"
    )
    c.drawString((m + 8) * mm, (m - 6) * mm, label)
    if plan.mat_left_mm is not None:
        c.drawString(
            (m + 8) * mm,
            (m + plan.area_h + 3.5) * mm,
            f"On the official A3 mat: course box top-left = {plan.mat_left_mm:.0f} mm from the mat's left edge, "
            f"{plan.mat_top_mm:.0f} mm from its top edge.",
        )
    warning = road_warning(plan)
    if warning:
        c.setFillColorRGB(0.8, 0.0, 0.0)
        c.setFont("Helvetica-Bold", 8)
        c.drawString((m + 8) * mm, (m + plan.area_h + 7) * mm, warning)  # 用紙の上の余白
        c.setFillGray(0.2)
        c.setFont("Helvetica", 7)
    if plan.pages > 1:
        c.drawString(
            (m + 8) * mm,
            (m - 9.5) * mm,
            f"Overlap {OVERLAP_MM:.0f} mm: align the corner marks and glue. Print at 100% (no scaling).",
        )
    # 縮尺の確認用の物差し（100mm）。印刷が縮小されていないか確かめる
    x0, y0 = m + plan.area_w - 100, m - 7
    c.setLineWidth(0.6)
    c.setStrokeGray(0.0)
    c.line(x0 * mm, y0 * mm, (x0 + 100) * mm, y0 * mm)
    for k in range(0, 101, 10):
        c.line((x0 + k) * mm, y0 * mm, (x0 + k) * mm, (y0 + (3 if k % 50 == 0 else 1.8)) * mm)
    c.drawString((x0 + 30) * mm, (y0 - 3.2) * mm, "100 mm")


def build_all(out_dir: Path = PRINT_DIR, mm_per_unit: float = MM_PER_UNIT) -> list[dict]:
    from . import benchmark

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for course in benchmark.load():
        track = course["track"]
        for style in ("paper", "film"):
            name = f"{course['id']}-a4-{style}.pdf"
            plan = render_pdf(
                track, out_dir / name, title=course["id"], style=style, mm_per_unit=mm_per_unit
            )
            rows.append({"course": course["id"], "style": style, "file": name, "pages": plan.pages})
        name = f"{course['id']}-a4-1page.pdf"
        plan = render_pdf(track, out_dir / name, title=course["id"], style="paper", fit_one_page=True)
        rows.append({"course": course["id"], "style": "1page", "file": name, "pages": plan.pages, "road_mm": plan.road_mm})
        name = f"{course['id']}-a3-mat.pdf"
        try:
            info = render_mat_pdf(track, out_dir / name, title=course["id"])
        except ValueError:  # マットに載らない（v1のコース）。A3版は出さない
            continue
        rows.append({"course": course["id"], "style": "a3-mat", "file": name, "pages": 1, "road_mm": info["road_mm"]})
    return rows


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--all", action="store_true", help="固定コース5本を app/print/ に出力する")
    p.add_argument("--seed", type=int, help="このシードで生成したコースを出力する")
    p.add_argument("--style", choices=["paper", "film"], default="paper")
    p.add_argument("--fit", action="store_true", help="A4 1枚に収まるまで縮小する")
    p.add_argument("--mat", action="store_true", help="公式プレイマット（A3横）の座標どおりに配置する（--seed と使う）")
    p.add_argument("--out", default="course.pdf")
    p.add_argument("--mm-per-unit", type=float, default=MM_PER_UNIT)
    args = p.parse_args(argv)
    if args.all:
        for r in build_all(mm_per_unit=args.mm_per_unit):
            print(r["file"], f"{r['pages']}枚")
    elif args.seed is not None:
        from .simulator.generator import generate_track

        if args.mat:
            from .simulator.generator import CourseConditions

            track = generate_track(args.seed, conditions=CourseConditions(fit_mat=True))
            render_mat_pdf(track, args.out, title=f"seed-{args.seed}", style=args.style)
            print(args.out, "A3横 1枚（マット座標）")
            return
        plan = render_pdf(
            generate_track(args.seed), args.out, title=f"seed-{args.seed}", style=args.style,
            mm_per_unit=args.mm_per_unit, fit_one_page=args.fit,
        )
        print(args.out, f"{plan.pages}枚")
    else:
        p.error("--all か --seed を指定してください")


if __name__ == "__main__":
    main()
