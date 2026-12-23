"""国内のカートコース集（#63）。固定コース（ベンチマーク）とは別に、実在のコースの形を、A3に収まる形にして持つ。

作り方（鈴鹿サーキット南コースの例）:

1. 公式ページの、コースの案内図（水色の線でコースを描いた画像）を見る。画像は、同梱しない（運営会社の著作物）
2. 画像から、道の線だけを抜き出し、細線化して、中心線にする。コース内の近道（連絡路）は除き、1周の順に並べる
3. なめらかな曲線にして、制御点（``points``）にまとめる。座標は、案内図の画素（x は右向き、y は下向き。3倍に拡大した画像の画素）
4. A3に収まる最大の大きさにする。横は、用紙の幅いっぱい。縦は、余裕のある分だけ、引き延ばす（最大 ``MAX_STRETCH`` 倍）。道幅は、toioが通れる幅（``width``）にする
5. 曲がりが、道幅の ``ratio`` 倍より急な所だけを、少しずつ丸める（富士・教習所と同じ方法。``svg_layouts.relax``）
6. 並走する道（弧の長さで離れた2か所）が、道幅の ``GAP_TARGET`` 倍より近い所を、少しずつ押し広げる。道が重ならないようにするため。実際のコースは、道幅に対して、並走する道が近い
7. 仕上げに、細かいギザギザを除き、なめらかにする（低周波だけを残す）

実際のコースの全長・幅員は、公式ページの値（``length_m``・``width_m``）。toio用の形は、それをA3に縮めた別物で、道幅の比は、実際より広い。
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .. import mat
from . import svg_layouts
from .layouts import catmull_rom_closed
from .track import Track

VERSION = "k1"  # コース集の版。固定コース（v1〜v7）と同じ仕組みで、アプリが読む（benchmark_k1.json・index_k1.json）
PATH = Path(__file__).resolve().parents[2] / "app" / "results" / f"benchmark_{VERSION}.json"
MAX_STRETCH = 1.3  # 縦を、横に対して、最大何倍まで引き延ばすか
GAP_TARGET = 1.2  # 並走する道の中心線の間隔を、道幅の何倍以上にするか（押し広げの目標）。富士は、約1.13倍
HARMONICS = 28  # 仕上げのなめらかさ。残す周波数の数（小さいほど、なめらか）


@dataclass(frozen=True)
class KartCourse:
    id: str
    label: str  # 実在のコース名は、「〇〇風」とする（簡略化した形であることを、名前で示す）
    location: str
    length_m: int  # 実際の全長 [m]（公式）
    width_m: int  # 実際の幅員 [m]（公式）
    source_title: str
    source_url: str
    points: tuple[tuple[int, int], ...]  # 制御点（案内図の画素。x は右向き、y は下向き）
    width: float  # toio用の道幅 [ユニット]
    ratio: float  # 曲がりの半径の下限 ÷ 道幅（これより急な所を丸める）
    note: str


# 鈴鹿サーキット南コース。公式の案内図（https://www.suzukacircuit.jp/course_s/ の「南コース」の図）の線を、トレースした。
# 1周は、長い直線（東向き）→ 右端の折り返し → 下の弧（西向き）→ 細長い折り返し → 中央のS字 → 左端の折り返し → 斜めの長い直線
SUZUKA_SOUTH = (
    (879, 263), (903, 268), (928, 273), (952, 278), (976, 284), (1000, 290), (1023, 296),
    (1047, 303), (1070, 311), (1093, 321), (1115, 332), (1136, 345), (1156, 359), (1175, 375),
    (1192, 393), (1205, 413), (1211, 437), (1203, 460), (1183, 473), (1158, 472), (1136, 462),
    (1116, 447), (1098, 431), (1077, 417), (1055, 406), (1032, 397), (1009, 390), (985, 385),
    (960, 381), (936, 378), (911, 377), (887, 377), (862, 379), (838, 384), (816, 394),
    (799, 412), (794, 436), (790, 460), (776, 480), (755, 493), (734, 504), (713, 517),
    (692, 531), (671, 544), (650, 556), (627, 566), (604, 575), (581, 583), (557, 590),
    (533, 596), (509, 600), (485, 600), (461, 593), (455, 571), (468, 551), (487, 535),
    (508, 523), (530, 511), (551, 498), (571, 484), (591, 470), (612, 456), (632, 443),
    (654, 430), (674, 417), (693, 401), (703, 378), (702, 354), (693, 331), (678, 312),
    (657, 299), (633, 294), (608, 294), (584, 296), (559, 297), (534, 295), (510, 293),
    (485, 293), (462, 301), (447, 320), (437, 343), (426, 365), (412, 385), (391, 397),
    (367, 398), (342, 393), (318, 388), (294, 386), (270, 392), (251, 408), (239, 429),
    (230, 452), (218, 474), (200, 490), (177, 495), (156, 482), (142, 462), (135, 438),
    (133, 414), (141, 391), (156, 371), (173, 354), (193, 338), (213, 324), (233, 310),
    (253, 296), (273, 281), (293, 267), (312, 252), (332, 237), (351, 222), (371, 207),
    (391, 192), (410, 177), (430, 163), (450, 148), (470, 134), (490, 119), (510, 104),
    (529, 89), (548, 73), (568, 60), (591, 50), (615, 53), (632, 70), (636, 94),
    (631, 118), (623, 141), (618, 165), (621, 189), (640, 203), (664, 210), (688, 215),
    (712, 221), (736, 227), (760, 233), (784, 239), (808, 246), (831, 252), (855, 257),
)

KART_COURSES: tuple[KartCourse, ...] = (
    KartCourse(
        id="suzuka-south",
        label="鈴鹿サーキット南コース風",
        location="三重県鈴鹿市",
        length_m=1264,
        width_m=10,
        source_title="鈴鹿サーキット コースガイド（南コース）",
        source_url="https://www.suzukacircuit.jp/course_s/",
        points=tuple(SUZUKA_SOUTH),
        width=26.0,
        ratio=0.35,
        note="公式の案内図の線をトレースして、A3に収まる大きさにした形です。実際の全長は1,264m、幅員は10mです。"
        "道幅は、toioが通れる幅にしたため、実際より広くなっています。折り返しの急な所は、少し丸めています。",
    ),
)


def parallel_gap(points: np.ndarray, width: float) -> float:
    """並走する道の中心線の、最小の間隔。弧の長さで、道幅の4倍より離れた2点の組だけを見る。道幅より小さいと、道が重なる。"""
    p = np.asarray(points, dtype=float)
    seg = np.linalg.norm(np.diff(np.vstack([p, p[0]]), axis=0), axis=1)
    s, total = np.r_[0.0, np.cumsum(seg)][:-1], float(seg.sum())
    d = np.linalg.norm(p[:, None, :] - p[None, :, :], axis=2)
    ds = np.abs(s[:, None] - s[None, :])
    d = np.where(np.minimum(ds, total - ds) > 4.0 * width, d, np.inf)
    return float(d.min())


def _spread(p: np.ndarray, width: float, box: tuple[float, float, float, float], iters: int = 400) -> np.ndarray:
    """並走する道が近すぎる所を、少しずつ押し広げる。元の形に戻る力と、なめらかにする力、用紙の範囲に収める力を、合わせる。"""
    target = GAP_TARGET * width
    lo, hi = np.array(box[:2]), np.array(box[2:])
    ref = p.copy()
    for it in range(iters):
        seg = np.linalg.norm(np.diff(np.vstack([p, p[0]]), axis=0), axis=1)
        s, total = np.r_[0.0, np.cumsum(seg)][:-1], float(seg.sum())
        diff = p[:, None, :] - p[None, :, :]
        d = np.linalg.norm(diff, axis=2)
        ds = np.abs(s[:, None] - s[None, :])
        near = (np.minimum(ds, total - ds) > 4.0 * width) & (d < target)
        if not near.any():
            break
        gap = np.where(near, (target - d) / np.maximum(d, 1e-9), 0.0)
        push = (diff * gap[:, :, None]).sum(axis=1) / np.maximum(near.sum(axis=1), 1)[:, None]
        p = p + 0.175 * push
        p = p + 0.04 * (ref - p)
        p = 0.85 * p + 0.075 * (np.roll(p, 1, 0) + np.roll(p, -1, 0))
        p = np.clip(p, lo, hi)
        if it % 20 == 0:  # 点の間隔が、偏らないように、取り直す（元の形も、同じ点数にそろえる）
            p = svg_layouts.resample(p, 2.0)
            ref = np.array([ref[int(i * len(ref) / len(p))] for i in range(len(p))])
    return p


def _smooth(p: np.ndarray, keep: int = HARMONICS, n: int = 512) -> np.ndarray:
    """閉じた曲線の、細かい凹凸を除く（周波数の低い成分だけを残す）。"""
    length = float(np.sum(np.linalg.norm(np.diff(np.vstack([p, p[0]]), axis=0), axis=1)))
    q = svg_layouts.resample(p, length / n)
    z = np.fft.fft(q[:, 0] + 1j * q[:, 1])
    z[np.abs(np.fft.fftfreq(len(z), 1.0 / len(z))) > keep] = 0.0
    r = np.fft.ifft(z)
    return np.c_[r.real, r.imag]


def build_points(course: KartCourse, page: str = "a3") -> np.ndarray:
    """中心線の点（用紙 ``page`` に収まる大きさ。マットの中心に置く）を返す。"""
    raw = catmull_rom_closed(np.array(course.points, dtype=float), 16)
    raw[:, 1] *= -1.0  # 画像は下向きが正。シミュレーターは上向きが正
    aw, ah, margin = mat.page_fit_area(page)
    box_w, box_h = aw - 2 * margin - course.width, ah - 2 * margin - course.width
    bb = raw.max(axis=0) - raw.min(axis=0)
    sx = box_w / bb[0]
    sy = min(box_h / bb[1], MAX_STRETCH * sx)  # 縦は、余裕のある分だけ引き延ばす
    q = raw * np.array([sx, sy])
    p = svg_layouts.relax(svg_layouts.resample(q, 2.0), course.ratio * course.width)
    center = (p.max(axis=0) + p.min(axis=0)) / 2.0
    half = np.array([box_w, box_h]) / 2.0
    p = _spread(p, course.width, (center[0] - half[0], center[1] - half[1], center[0] + half[0], center[1] + half[1]))
    p = _smooth(p)
    return p - (p.max(axis=0) + p.min(axis=0)) / 2.0 + np.array(mat.MAT_CENTER)


def build_track(course: KartCourse, page: str = "a3") -> Track:
    return Track(build_points(course, page), course.width, closed=True, spacing=5.0, track_id=course.id, name=course.label)


def course_dict(course: KartCourse, page: str = "a3") -> dict:
    """固定コースと同じ形式（``benchmark.build`` の ``courses`` の要素）に、コース集の情報を足した辞書。"""
    t = build_track(course, page)
    return {
        "id": course.id,
        "label": course.label,
        "difficulty": "kart",
        "source_seed": None,
        "width": round(t.width, 2),
        "length": round(t.length, 1),
        "min_radius_ratio": round(t.min_radius() / t.width, 2),
        "closed": True,
        "centerline": [[round(float(x), 2), round(float(y), 2)] for x, y in t.points],
        "shape": course.id,
        "note": course.note,
        "page": page,
        "location": course.location,
        "real_length_m": course.length_m,
        "real_width_m": course.width_m,
        "source": {"title": course.source_title, "url": course.source_url},
    }


def build_collection(page: str = "a3") -> dict:
    from .. import benchmark  # 車の大きさ・速さは、固定コースと同じ（アプリが読む）

    return {
        "version": VERSION,
        "courses": [course_dict(c, page) for c in KART_COURSES],
        "vehicle": benchmark.build("v7")["vehicle"],
    }


if __name__ == "__main__":
    PATH.write_text(json.dumps(build_collection(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"書き出しました: {PATH}")
