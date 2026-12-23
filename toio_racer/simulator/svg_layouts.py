"""SVGの道の線から、固定コースの形を作る（#65）。

利用者が提供したSVG（富士スピードウェイ・教習所を線で描いたもの）の中心線を、次の手順で、A4横1枚に実寸で収まる形にする。

1. SVGの線（直線・曲線）を、細かい折れ線にする（y軸は、シミュレーターに合わせて上向きにする）
2. 縦横の比を変えず（等倍）、A4に収まる最大の大きさに縮小する。道幅も、決めた値（``width``）にする
3. 曲がりが、道幅の ``ratio`` 倍より急な所だけを、少しずつ丸める（急すぎて、走れない所を、なくすため）

SVGの文字・施設・絵は、使わない。道の線の形だけを使う。
"""

from __future__ import annotations

import re

import numpy as np

from .. import mat

# 富士スピードウェイ（提供されたSVG）。始点で道が二重になる部分（出だしの短い曲線）は、除いた
FUJI_D = (
    "M 395,375 L 1065,375 C 1140,375 1175,400 1175,440 C 1175,480 1140,500 1080,510 L 1000,522 "
    "C 930,532 920,565 940,620 C 965,685 935,740 865,755 C 795,770 735,735 735,675 "
    "C 735,625 770,565 745,515 C 720,465 665,480 645,530 C 625,580 625,660 565,725 "
    "C 500,800 405,810 265,810 C 175,810 105,795 105,735 C 105,680 155,625 215,625 "
    "C 275,625 315,685 365,685 C 415,685 450,650 450,595 C 450,535 410,500 345,490 L 305,483 "
    "C 250,474 225,455 225,440 C 225,405 270,375 395,375 Z"
)

# 教習所（提供されたSVG）。実際は、交差点・環状交差点がつながった道路網。
# 1周のコースとして、外周の上辺 → 環状交差点を回る → 右下から下辺 → S字 → 左の縦道、とたどる
SCHOOL_D = (
    "M 430,52 H 770 V 300 H 842 "
    "C 842,245 885,210 940,210 H 980 C 1035,210 1060,245 1060,300 V 480 "
    "C 1060,535 1025,570 970,570 H 930 C 875,570 842,535 842,480 H 770 V 744 H 430 V 610 "
    "H 520 C 520,570 545,550 580,550 C 620,550 640,530 640,500 C 640,470 620,445 580,445 "
    "C 545,445 520,430 520,390 H 430 V 52 Z"
)

# 名前 → (SVGの線, 道幅[ユニット], 丸める強さ[道幅の何倍より急な所を丸めるか])
SVG_LAYOUTS = {
    "fuji_svg": (FUJI_D, 16.0, 0.35),
    "driving_school_svg": (SCHOOL_D, 14.0, 0.35),
}


def parse_path(d: str, n: int = 24) -> np.ndarray:
    """SVGの道の線（M・L・H・V・C・Z、絶対座標）を、折れ線にする。"""
    tok = re.findall(r"[MLHVCZ]|-?\d+\.?\d*", d)
    i, cmd, cur, pts = 0, None, None, []

    def num() -> float:
        nonlocal i
        v = float(tok[i])
        i += 1
        return v

    while i < len(tok):
        if re.match(r"[MLHVCZ]", tok[i]):
            cmd = tok[i]
            i += 1
        if cmd in ("M", "L"):
            cur = np.array([num(), num()])
            pts.append(cur)
        elif cmd == "H":
            cur = np.array([num(), cur[1]])
            pts.append(cur)
        elif cmd == "V":
            cur = np.array([cur[0], num()])
            pts.append(cur)
        elif cmd == "C":
            p1, p2, p3 = (np.array([num(), num()]) for _ in range(3))
            for k in range(1, n + 1):
                u = k / n
                pts.append((1 - u) ** 3 * cur + 3 * (1 - u) ** 2 * u * p1 + 3 * (1 - u) * u * u * p2 + u**3 * p3)
            cur = p3
        elif cmd == "Z":
            cmd = None
    return np.array(pts)


def resample(p: np.ndarray, step: float) -> np.ndarray:
    """閉じた折れ線を、``step`` 間隔の点にする。"""
    p = np.vstack([p, p[0]])
    seg = np.linalg.norm(np.diff(p, axis=0), axis=1)
    p = p[np.r_[True, seg > 1e-9]]
    s = np.r_[0.0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    u = np.linspace(0.0, s[-1], int(s[-1] / step), endpoint=False)
    return np.c_[np.interp(u, s, p[:, 0]), np.interp(u, s, p[:, 1])]


def _radii(p: np.ndarray) -> np.ndarray:
    a, c = np.roll(p, 1, 0), np.roll(p, -1, 0)
    ab, bc, ca = (np.linalg.norm(x, axis=1) for x in (p - a, c - p, c - a))
    cross = np.abs((p[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (p[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]))
    return ab * bc * ca / np.maximum(2.0 * cross, 1e-9)


def relax(p: np.ndarray, rmin: float, iters: int = 8000) -> np.ndarray:
    """曲がりの半径が ``rmin`` より小さい所と、その周りだけを、少しずつ丸める。"""
    for _ in range(iters):
        bad = _radii(p) < rmin
        if not bad.any():
            break
        near = bad | np.roll(bad, 1) | np.roll(bad, -1) | np.roll(bad, 2) | np.roll(bad, -2)
        avg = 0.5 * (np.roll(p, 1, 0) + np.roll(p, -1, 0))
        p = np.where(near[:, None], 0.6 * p + 0.4 * avg, p)
    return p


def shape_gap(a: np.ndarray, b: np.ndarray, n: int = 240) -> float:
    """2つの形（閉じた中心線）の、形の違い。大きさ・位置・向き（左右反転・小さな傾き）の違いは、除いて比べる。

    どちらも、重心を原点にして、対角線の長さを1にそろえる。そのうえで、``a`` の点から、``b`` の最も近い点までの
    距離の平均と、``b`` の点から ``a`` の最も近い点までの距離の平均を、足して2で割る（片方向だけだと、
    ``b`` の一部だけをなぞる、単純な輪も、近いと見えてしまうため）。左右反転と±20度の傾きの中で、いちばん小さくなる
    組み合わせで返す（0なら、同じ形。0.05なら、対角線の5%）。
    """
    def norm(p: np.ndarray) -> np.ndarray:
        q = resample(p, float(np.sum(np.linalg.norm(np.diff(np.vstack([p, p[0]]), axis=0), axis=1))) / n)
        q = q - q.mean(axis=0)
        return q / np.linalg.norm(q.max(axis=0) - q.min(axis=0))

    ra, rb = norm(a), norm(b)
    best = np.inf
    for flip in (1.0, -1.0):
        for deg in range(-20, 21, 4):
            t = np.radians(deg)
            rot = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
            q = (ra * np.array([flip, 1.0])) @ rot.T
            dist = np.linalg.norm(q[:, None, :] - rb[None, :, :], axis=2)
            best = min(best, float(0.5 * (dist.min(axis=1).mean() + dist.min(axis=0).mean())))
    return best


def _scale_to_page(p: np.ndarray, width: float, page: str = "a4") -> tuple[np.ndarray, float]:
    aw, ah, margin = mat.page_fit_area(page)
    bb = p.max(0) - p.min(0)
    s = min((aw - 2 * margin - width) / bb[0], (ah - 2 * margin - width) / bb[1])
    return p * s, float(s)


scale_to_page = _scale_to_page  # 他の形（楕円など）も、用紙に収まる最大の大きさにするために使う


def build(name: str, step: float = 2.0, page: str = "a4") -> tuple[np.ndarray, float]:
    """形の名前から、中心線の点（用紙 ``page`` に収まる大きさ）と、道幅を返す。a3 は、道幅も、A4の約1.44倍（#256）。"""
    d, width, ratio = SVG_LAYOUTS[name]
    width = width * mat.page_scale(page)
    raw = parse_path(d)
    raw[:, 1] *= -1.0  # SVGは下向きが正。シミュレーターは上向きが正
    best = None
    for swap in (False, True):  # 縦長の形は、横にしたほうが、大きくできる
        q = raw[:, ::-1] if swap else raw
        sc, s = _scale_to_page(q, width, page)
        if best is None or s > best[1]:
            best = (sc, s)
    pts = resample(best[0], step)
    return relax(pts, ratio * width), width
