"""公式の案内図（画像）から、コースの制御点を作る（#63）。開発用の道具。CIでは動かさない。

使い方（鈴鹿サーキット南コースの例）::

    python scripts/trace_course_map.py map02.gif            # 制御点を表示する
    python scripts/trace_course_map.py map02.gif --check    # リポジトリに入っている制御点と、一致するかを確かめる

必要なもの: Pillow・SciPy（実行時の本体（``toio_racer``）は、使わない）。
画像は、運営会社の著作物のため、リポジトリに入れない。公式ページ（docs/kart-courses.md）から取得して使う。

処理は、docs/kart-courses.md の「トレースの手順」と同じ。

1. 道の線（色）だけを抜き出し、3倍に拡大する
2. 細線化（Zhang-Suen）して、中心線にする
3. コース内の近道（連絡路）を、範囲を指定して消す
4. 1周の順に置いた通過点の間を、最短経路でつなぎ、1周の点列にする
5. なめらかにして（周期スプライン）、等間隔の制御点にする
"""

from __future__ import annotations

import argparse
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.interpolate import splev, splprep
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

UP = 3  # 画像の拡大倍率

# 鈴鹿サーキット南コースの案内図（481×221px）。座標は、3倍に拡大した画像の画素。
PRESETS = {
    "suzuka-south": {
        "line": {"b_min": 171, "r_max": 119, "g_min": 121, "g_max": 209},  # 道の線の色（水色）
        "x_max": 414,  # これより右（建物・施設の絵）は、使わない（元の画像の画素）
        # 消す範囲 (y0, y1, x0, x1)。コース内の近道: 左右の連絡路と、中央の短い連結
        "erase": [(212, 291, 598, 628), (222, 292, 660, 685), (400, 426, 712, 789)],
        # 1周の順に置いた通過点 (x, y)。長い直線（東向き）の上から始め、右端の折り返し、下の弧、細長い折り返し、
        # 中央のS字、左端の折り返し、斜めの長い直線、の順
        "waypoints": [
            (880, 262), (1190, 470), (900, 375), (800, 445), (470, 590), (600, 470), (705, 350), (630, 297),
            (520, 295), (430, 320), (330, 388), (180, 495), (380, 209), (610, 100), (620, 185), (650, 207),
        ],
        "controls": 140,
    }
}


def line_mask(path: str, cfg: dict) -> np.ndarray:
    a = np.asarray(Image.open(path).convert("RGB")).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    c = cfg["line"]
    m = (b > c["b_min"] - 1) & (r < c["r_max"] + 1) & (g > c["g_min"] - 1) & (g < c["g_max"] + 1)
    m[:, cfg["x_max"] + 1 :] = False
    big = np.asarray(Image.fromarray((m * 255).astype("uint8")).resize((m.shape[1] * UP, m.shape[0] * UP), Image.BILINEAR)) > 127
    lab, n = ndi.label(big)
    sizes = ndi.sum(big, lab, range(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))  # 最大の連結成分（ゴミを除く）


def thin(img: np.ndarray) -> np.ndarray:
    """Zhang-Suen の細線化。"""
    img = img.copy().astype(np.uint8)
    while True:
        changed = False
        for step in (0, 1):
            p = np.pad(img, 1)
            nb = [p[0:-2, 1:-1], p[0:-2, 2:], p[1:-1, 2:], p[2:, 2:], p[2:, 1:-1], p[2:, 0:-2], p[1:-1, 0:-2], p[0:-2, 0:-2]]
            count = sum(nb)
            trans = sum(((nb[i] == 0) & (nb[(i + 1) % 8] == 1)).astype(np.uint8) for i in range(8))
            if step == 0:
                c = (nb[0] * nb[2] * nb[4] == 0) & (nb[2] * nb[4] * nb[6] == 0)
            else:
                c = (nb[0] * nb[2] * nb[6] == 0) & (nb[0] * nb[4] * nb[6] == 0)
            rm = (img == 1) & (count >= 2) & (count <= 6) & (trans == 1) & c
            if rm.any():
                img[rm] = 0
                changed = True
        if not changed:
            return img.astype(bool)


def loop_path(skel: np.ndarray, cfg: dict) -> np.ndarray:
    """細線の上で、通過点の間を最短経路でつなぎ、1周の点列（x, y。y は下向き）にする。"""
    sk = skel.copy()
    for y0, y1, x0, x1 in cfg["erase"]:
        sk[y0:y1, x0:x1] = False
    ys, xs = np.nonzero(sk)
    idx = {(y, x): i for i, (y, x) in enumerate(zip(ys.tolist(), xs.tolist()))}
    rows, cols, w = [], [], []
    for (y, x), i in idx.items():
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if (dy or dx) and (y + dy, x + dx) in idx:
                    rows.append(i)
                    cols.append(idx[(y + dy, x + dx)])
                    w.append(1.4142 if dy and dx else 1.0)
    graph = coo_matrix((w, (rows, cols)), shape=(len(idx), len(idx))).tocsr()
    pix = np.array(list(idx))
    ids = [int(np.argmin((pix[:, 0] - y) ** 2 + (pix[:, 1] - x) ** 2)) for x, y in cfg["waypoints"]]
    full: list[int] = []
    for k, a in enumerate(ids):
        b = ids[(k + 1) % len(ids)]
        _, pred = dijkstra(graph, indices=a, return_predecessors=True)
        seg = [b]
        while seg[-1] != a:
            seg.append(int(pred[seg[-1]]))
        full += seg[::-1][:-1]
    p = pix[full]
    return np.c_[p[:, 1], p[:, 0]].astype(float)


def control_points(xy: np.ndarray, n: int) -> np.ndarray:
    """周期スプラインでなめらかにして、等間隔の ``n`` 点にする（整数に丸める）。"""
    closed = np.vstack([xy, xy[0]])
    s = np.r_[0.0, np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))]
    u = np.linspace(0, s[-1], int(s[-1] / 10), endpoint=False)
    pts = np.c_[np.interp(u, s, closed[:, 0]), np.interp(u, s, closed[:, 1])]
    tck, _ = splprep([pts[:, 0], pts[:, 1]], per=True, s=len(pts) * 4.0)
    x, y = splev(np.linspace(0, 1, 400, endpoint=False), tck)
    sm = np.c_[x, y]
    c = np.vstack([sm, sm[0]])
    s2 = np.r_[0.0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
    v = np.linspace(0, s2[-1], n, endpoint=False)
    return np.round(np.c_[np.interp(v, s2, c[:, 0]), np.interp(v, s2, c[:, 1])]).astype(int)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("image", help="公式の案内図の画像")
    ap.add_argument("--preset", default="suzuka-south", choices=sorted(PRESETS))
    ap.add_argument("--check", action="store_true", help="リポジトリに入っている制御点と比べる")
    args = ap.parse_args(argv)
    cfg = PRESETS[args.preset]
    pts = control_points(loop_path(thin(line_mask(args.image, cfg)), cfg), cfg["controls"])
    if args.check:
        from toio_racer.simulator import kart_courses

        saved = np.array([c for c in kart_courses.KART_COURSES if c.id == args.preset][0].points)
        gap = float(np.abs(saved - pts).max())
        print(f"制御点 {len(pts)}点。リポジトリの値との最大の差: {gap:.0f}px（0なら、完全に一致）")
        return 0 if gap <= 1 else 1
    for i in range(0, len(pts), 7):
        print("    " + ", ".join(f"({x}, {y})" for x, y in pts[i : i + 7].tolist()) + ",")
    return 0


if __name__ == "__main__":
    sys.exit(main())
