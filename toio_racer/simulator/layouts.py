"""手で設計した固定コースの形（#62）。

生成器（ランダム）では作れない、実在のコース・身近なコースに寄せた形を、制御点から作る。
制御点を、閉じた滑らかな曲線（Catmull-Rom）でつなぎ、A4（横）1枚に収まる大きさで、マットの中心に置く。

- ``oval``: オーバル（楕円を基本にした、やさしい形）
- ``fuji``: 富士スピードウェイのカートコース風（利用者が添付した案内図の形を参考にした、簡略化した形）
- ``driving_school``: 教習所風。S字・クランク（直角の曲がり）・直角に近い角を並べる

座標は、x が右、y が上（シミュレーターと同じ）。単位は、toioの座標のユニット（1ユニット ≒ 1.38mm）。
"""

from __future__ import annotations

import numpy as np

from ..mat import MAT_CENTER, page_scale
from . import svg_layouts
from .track import Track

ROAD_WIDTH = 26.0  # 約36mm。toio本体（31.8mm）の約1.13倍。これより狭いと、toioが通れない


def catmull_rom_closed(points: np.ndarray, per_segment: int = 24) -> np.ndarray:
    """閉じた制御点列を、Catmull-Rom（centripetal）で、滑らかな折れ線にする。"""
    p = np.asarray(points, dtype=float)
    n = len(p)
    out = []
    for i in range(n):
        p0, p1, p2, p3 = p[(i - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]
        t0 = 0.0
        t1 = t0 + np.linalg.norm(p1 - p0) ** 0.5
        t2 = t1 + np.linalg.norm(p2 - p1) ** 0.5
        t3 = t2 + np.linalg.norm(p3 - p2) ** 0.5
        t = np.linspace(t1, t2, per_segment, endpoint=False)[:, None]
        a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
        a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
        a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
        b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
        b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
        out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    return np.vstack(out)


def fillet_polygon(corners, per_arc: int = 10) -> np.ndarray:
    """閉じた多角形の各頂点を、指定の半径の円弧で丸める。``corners`` は (x, y, 半径) の列。"""
    c = np.asarray(corners, dtype=float)
    n = len(c)
    out = []
    for i in range(n):
        prev, cur, nxt = c[(i - 1) % n, :2], c[i, :2], c[(i + 1) % n, :2]
        r = c[i, 2]
        if r <= 0:
            out.append(cur)
            continue
        u1, u2 = (prev - cur), (nxt - cur)
        l1, l2 = np.linalg.norm(u1), np.linalg.norm(u2)
        u1, u2 = u1 / l1, u2 / l2
        ang = np.arccos(np.clip(np.dot(u1, u2), -1.0, 1.0))  # 頂点の内角
        d = r / np.tan(ang / 2.0)  # 頂点から、円弧の接点までの距離
        if d > min(l1, l2) * 0.999:
            raise ValueError(f"頂点{i}の半径が大きすぎます（接点が、辺をはみ出す）")
        a, b = cur + u1 * d, cur + u2 * d
        bis = (u1 + u2) / np.linalg.norm(u1 + u2)
        center = cur + bis * (r / np.sin(ang / 2.0))
        va, vb = a - center, b - center
        th0, th1 = np.arctan2(va[1], va[0]), np.arctan2(vb[1], vb[0])
        dth = (th1 - th0 + np.pi) % (2 * np.pi) - np.pi  # 短いほうの回り方
        for k in range(per_arc + 1):
            th = th0 + dth * k / per_arc
            out.append(center + r * np.array([np.cos(th), np.sin(th)]))
    return np.array(out)


def turtle_closed(commands, step: float = 2.0) -> np.ndarray:
    """直線と円弧の列から、閉じた中心線を作る。

    ``("S", 長さ)``: 直線。長さが ``None`` のものは、コースが閉じるように、自動で決める（ちょうど2つ必要）。
    ``("A", 半径, 角度[度])``: 円弧。角度が正なら左、負なら右に曲がる。曲がりの合計は、360度（反時計回り）であること。
    半径を指定するので、曲がりの強さ（コース幅に対する最小半径）を、設計で保てる。
    """
    total = sum(c[2] for c in commands if c[0] == "A")
    if abs(abs(total) - 360.0) > 1e-6:
        raise ValueError(f"曲がりの合計が360度になっていません（{total}度）")
    free = [i for i, c in enumerate(commands) if c[0] == "S" and c[1] is None]
    if len(free) != 2:
        raise ValueError("長さを自動で決める直線は、ちょうど2つ必要です")

    def walk(lengths):
        pos, th = np.zeros(2), 0.0
        pts = []
        for c, ln in zip(commands, lengths):
            if c[0] == "S":
                n = max(int(np.ceil(ln / step)), 1)
                for k in range(n):
                    pts.append(pos + np.array([np.cos(th), np.sin(th)]) * ln * k / n)
                pos = pos + np.array([np.cos(th), np.sin(th)]) * ln
            else:
                r, dth = c[1], np.radians(c[2])
                sign = 1.0 if dth > 0 else -1.0
                centre = pos + sign * r * np.array([-np.sin(th), np.cos(th)])
                n = max(int(np.ceil(abs(dth) * r / step)), 2)
                for k in range(n):
                    a = th + dth * k / n
                    pts.append(centre - sign * r * np.array([-np.sin(a), np.cos(a)]))
                pos = centre - sign * r * np.array([-np.sin(th + dth), np.cos(th + dth)])
                th += dth
        return np.array(pts), pos

    base = [c[1] if c[0] == "S" else 0.0 for c in commands]
    for i in free:
        base[i] = 0.0
    _, end0 = walk(base)
    cols = []
    for i in free:
        trial = list(base)
        trial[i] = 1.0
        cols.append(walk(trial)[1] - end0)
    sol = np.linalg.solve(np.array(cols).T, -end0)
    if (sol <= 0).any():
        raise ValueError(f"自動で決める直線の長さが負になります（{sol}）。形の設計を見直してください")
    lengths = list(base)
    for i, v in zip(free, sol):
        lengths[i] = float(v)
    return walk(lengths)[0]


def _oval() -> np.ndarray:
    th = np.linspace(0.0, 2.0 * np.pi, 240, endpoint=False)
    a, b = 74.0, 47.0
    # 少しだけ卵形（右が少し細い）
    return np.stack([a * np.cos(th), b * np.sin(th) * (1.0 + 0.06 * np.cos(th))], axis=1)


def _fuji() -> np.ndarray:
    # 富士スピードウェイのカートコースの案内図（利用者が添付）を参考にした、簡略化した形（時計回り）。
    # 上の長いホームストレート → 右端の折り返し → 中央のS字 → 左端の回り込み。
    # 実物は道幅に対して長く、toioの道幅に合わせるとA4に収まらないため、特徴だけを残した
    return turtle_closed([
        ("S", None),                                   # 長いホームストレート（東向き。長さは自動）
        ("A", 36.0, -180.0),                           # 右端の折り返し
        ("A", 21.5, -50.0), ("A", 21.5, 50.0), ("A", 21.5, 50.0), ("A", 21.5, -50.0),   # 中央のS字
        ("A", 34.0, -90.0), ("S", None), ("A", 34.0, -90.0),                            # 左端の回り込み（高さは自動）
    ])


def _driving_school() -> np.ndarray:
    r = 22.0  # 道幅の約0.73倍。教習所の、きつい角を表す
    # 時計回り。上辺にクランク（直角に曲がって、また直角に戻る段差）、下辺にS字、四隅は丸みをつけた直角
    return turtle_closed([
        ("S", 6.0),
        ("A", r, -90.0), ("A", r, 90.0),               # クランク（右に曲がって、左に戻る。2r下がる）
        ("S", None),                                   # 上辺の続き（自動）
        ("A", r, -90.0),                               # 右上
        ("S", None),                                   # 右辺（自動）
        ("A", r, -90.0),                               # 右下
        ("S", 6.0), ("A", r, -40.0), ("A", r, 40.0),   # S字（少し上がる）
        ("S", 70.0),                                   # 下辺
        ("A", r, -90.0),                               # 左下
        ("S", 36.0),                                   # 左辺
        ("A", r, -90.0),                               # 左上
    ])


LAYOUTS = {"oval": _oval, "fuji": _fuji, "driving_school": _driving_school}


def layout_names() -> list[str]:
    return list(LAYOUTS) + list(svg_layouts.SVG_LAYOUTS)


def layout_width(name: str, page: str = "a4") -> float:
    """形ごとの道幅。SVGから作った形は、それぞれ決めた値。用紙が a3 なら、A4の約1.44倍（#256）。"""
    base = svg_layouts.SVG_LAYOUTS[name][1] if name in svg_layouts.SVG_LAYOUTS else ROAD_WIDTH
    return base * page_scale(page)


def layout_points(name: str, page: str = "a4") -> np.ndarray:
    """形の中心線を、マットの中心に置いて返す。用紙が a3 なら、形も、A4の約1.44倍（SVG由来の形は、A3に収まる最大の大きさ）。"""
    if name in svg_layouts.SVG_LAYOUTS:
        pts = svg_layouts.build(name, page=page)[0]
    elif page == "a4":
        pts = LAYOUTS[name]()  # v4・v5の形は、これまでどおり（変えない）
    else:  # A3: 形を、用紙に収まる最大の大きさにする（SVG由来の形と同じ）
        pts = svg_layouts.scale_to_page(LAYOUTS[name](), layout_width(name, page), page)[0]
    return pts - (pts.max(axis=0) + pts.min(axis=0)) / 2.0 + np.array(MAT_CENTER)


def layout_track(name: str, width: float | None = None, spacing: float = 5.0, page: str = "a4") -> Track:
    width = layout_width(name, page) if width is None else width
    return Track(layout_points(name, page), width, closed=True, spacing=spacing, track_id=name, name=name)
