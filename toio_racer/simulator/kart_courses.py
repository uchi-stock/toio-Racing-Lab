"""国内のカートコース集（#63）。固定コース（ベンチマーク）とは別に、実在のコースの形を、A3に収まる形にして持つ。

作り方（鈴鹿サーキット南コースの例）:

1. 公式ページの、コースの案内図（水色の線でコースを描いた画像）を見る。画像は、同梱しない（運営会社の著作物）
2. 画像から、道の線だけを抜き出し、細線化して、中心線にする。コース内の近道（連絡路）は除き、1周の順に並べる
3. なめらかな曲線にして、制御点（``points``）にまとめる。座標は、案内図の画素（x は右向き、y は下向き。3倍に拡大した画像の画素）
4. A3に収まる最大の大きさにする。横は、用紙の幅いっぱい。縦は、余裕のある分だけ、引き延ばす（最大 ``MAX_STRETCH`` 倍）。道幅は、toioが通れる幅（``width``）にする
5. 曲がりが、道幅の ``ratio`` 倍より急な所だけを、少しずつ丸める（富士・教習所と同じ方法。``svg_layouts.relax``）
6. 並走する道（弧の長さで離れた2か所）が、道幅の ``GAP_TARGET`` 倍より近い所を、少しずつ押し広げる。道が重ならないようにするため。実際のコースは、道幅に対して、並走する道が近い
7. 仕上げに、細かいギザギザを除き、なめらかにする（低周波だけを残す）

立体交差のあるコース（鈴鹿サーキットの本コース。8の字）は、平面のマットでは、交差点になる（``crossings`` = 1）。
6の押し広げでは、交差点の近く（2本の道が、斜めに交わる所）を、除く。並走する（向きが近い）道だけを、押し広げる。
交差点でも、シミュレーターは、前回の位置の近くだけを探すため（``Track.project`` の ``hint``）、道を取り違えない。

実際のコースの全長・幅員は、公式ページの値（``length_m``・``width_m``）。toio用の形は、それをA3に縮めた別物で、道幅の比は、実際より広い。
"""

from __future__ import annotations

import functools
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .. import mat
from . import svg_layouts
from .layouts import catmull_rom_closed
from .track import Track

VERSION = "k2"  # コース集の版。k1と同じコースで、走行制約（#563）のある車両で測り直す。アプリが読む（benchmark_k2.json・index_k2.json）
PATH = Path(__file__).resolve().parents[2] / "app" / "results" / f"benchmark_{VERSION}.json"
MAX_STRETCH = 1.3  # 縦を、横に対して、最大何倍まで引き延ばすか
GAP_TARGET = 1.2  # 並走する道の中心線の間隔を、道幅の何倍以上にするか（押し広げの目標）。富士は、約1.13倍
HARMONICS = 28  # 仕上げのなめらかさ。残す周波数の数（小さいほど、なめらか）
CROSS_COS = 0.8  # 2本の道の向きの角のcosが、これより小さい（約37度より大きく交わる）所は、並走ではなく、交差として扱う


@dataclass(frozen=True)
class KartCourse:
    id: str
    label: str  # 実在のコース名は、言い切りにする（「〇〇風」とはしない）
    location: str
    length_m: int  # 実際の全長 [m]（公式）
    width_m: int  # 実際の幅員 [m]（公式）
    source_title: str
    source_url: str
    points: tuple[tuple[int, int], ...]  # 制御点（案内図の画素。x は右向き、y は下向き）
    width: float  # toio用の道幅 [ユニット]
    ratio: float  # 曲がりの半径の下限 ÷ 道幅（これより急な所を丸める）
    note: str
    stretch: float = MAX_STRETCH  # 縦を、横に対して、最大何倍まで引き延ばすか
    crossings: int = 0  # 平面での交差点の数（立体交差の8の字は、1）
    rounds: int = 0  # 1以上なら、「最初の形を錨にした押し広げ」と「丸め」を、この回数、交互に繰り返す（形が細長く、道が詰まるコース用）
    gap_target: float = GAP_TARGET  # 並走する道の中心線の間隔の目標（道幅の何倍）。``rounds`` が1以上のときだけ使う
    anchor: float = 0.03  # 錨（最初の形）へ引き戻す力。大きいほど、元の形を保つ。``rounds`` が1以上のときだけ使う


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

# 鈴鹿サーキットの本コース（国際レーシングコース）。公式のコースガイドのPDF（https://www.suzukacircuit.jp/course_s/ の
# 「コースガイドPDFダウンロード」）の1ページ目、「Sector 位置」の図の、コースの太い線を、トレースした。
# 座標は、その図を300dpiで書き出した画像の画素（x は右向き、y は下向き。図の左上が、原点）。1周は、運転する順に並べた。
# 走る向きは、グランドスタンドの直線（右下向き）→ 1・2コーナー → S字・逆バンク → デグナー → 立体交差（くぐる）→ ヘアピン
# → スプーン → 西ストレート → 立体交差（越える）→ 130R → シケイン → 最終コーナー。立体交差は、平面では、1か所の交差点になる。
SUZUKA_CIRCUIT = (
    (870, 62), (930, 102), (1000, 146), (1070, 190), (1130, 228), (1170, 252),
    (1190, 262), (1198, 280), (1199, 305), (1196, 330), (1182, 348), (1157, 359),
    (1135, 350), (1108, 326), (1080, 303), (1060, 290), (1035, 284), (1010, 289),
    (995, 287), (975, 272), (960, 245), (950, 227), (935, 217), (910, 217),
    (885, 222), (860, 227), (840, 220), (830, 200), (829, 180), (830, 150),
    (825, 125), (810, 107), (785, 92), (750, 85), (710, 92), (680, 107),
    (660, 125), (645, 165), (625, 220), (610, 262), (590, 272), (560, 287),
    (545, 293), (535, 285), (520, 262), (505, 245), (488, 218), (470, 182),
    (455, 150), (449, 125), (452, 95), (448, 65), (440, 57), (432, 62),
    (425, 85), (415, 120), (402, 155), (390, 178), (375, 195), (360, 205),
    (330, 215), (300, 218), (250, 215), (210, 205), (180, 180), (150, 150),
    (130, 128), (100, 102), (70, 92), (40, 105), (25, 130), (23, 155),
    (32, 172), (55, 182), (100, 195), (150, 210), (200, 222), (250, 230),
    (300, 234), (350, 236), (400, 238), (450, 240), (500, 240), (560, 239),
    (585, 220), (600, 190), (625, 148), (650, 102), (672, 68), (690, 50),
    (712, 40), (750, 30), (785, 22), (820, 30), (845, 45),
)

# 筑波サーキット（コース2000。4輪）。Wikimedia Commons の Tsukuba-circuit.svg
# （https://en.wikipedia.org/wiki/Tsukuba_Circuit に掲載）の線を、トレースした。画像は、同梱しない。
# 座標は、案内図を90度回して、A3横に収まる向きにした画素（x は右向き、y は下向き）。1周は、運転する順に並べた。
# 走る向きは、メインストレート（左の縦の直線）→ 1コーナー・第1ヘアピン（左上）→ ダンロップコーナー（中央）
# → 第2ヘアピン → バックストレート（右上へ斜め）→ 最終コーナー（右上の折り返し）→ 左下へ斜めに戻る。
# 2輪用のシケイン（コース長2,070mになる近道）は、除いた。4輪のコース長は、2,045m。
TSUKUBA_CIRCUIT = (
    (210, 528), (216, 492), (221, 455), (226, 419), (231, 383), (236, 347),
    (240, 311), (245, 275), (250, 238), (255, 202), (263, 167), (280, 135),
    (313, 123), (348, 132), (378, 153), (391, 186), (386, 222), (374, 257),
    (362, 291), (353, 326), (345, 362), (342, 399), (343, 435), (349, 471),
    (356, 507), (357, 543), (344, 577), (327, 609), (323, 645), (344, 674),
    (378, 685), (407, 666), (416, 631), (418, 594), (419, 558), (420, 521),
    (423, 485), (431, 449), (452, 421), (487, 411), (524, 411), (560, 413),
    (597, 415), (633, 412), (668, 403), (700, 386), (727, 361), (750, 333),
    (772, 304), (794, 275), (812, 243), (822, 208), (827, 172), (833, 136),
    (851, 105), (885, 96), (914, 118), (921, 153), (908, 187), (888, 217),
    (866, 246), (844, 275), (822, 304), (799, 333), (778, 362), (756, 392),
    (735, 421), (713, 451), (691, 480), (669, 509), (647, 538), (625, 567),
    (603, 597), (582, 626), (561, 656), (540, 686), (517, 714), (491, 740),
    (461, 760), (427, 773), (391, 777), (354, 774), (319, 764), (286, 749),
    (256, 728), (231, 702), (212, 671), (202, 636), (200, 600), (203, 563),
)

# モビリティリゾートもてぎ（レーシングコース。フルコース）。Wikimedia Commons の Twin_Ring_Motegi_map.svg
# （https://commons.wikimedia.org/wiki/File:Twin_Ring_Motegi_map.svg 。パブリックドメイン）の線を、トレースした。
# 画像は、同梱しない。座標は、案内図の画素（x は右向き、y は下向き）。1周は、運転する順（時計回り）に並べた。
# 走る向きは、ホームストレート（左の斜めの直線）→ 1・2コーナー（左上の折り返し）→ 3・4コーナー（中央下）
# → 5コーナー（左上のヘアピン）→ S字・V字コーナー（中央上）→ ヘアピンコーナー（右上の折り返し）
# → ダウンヒルストレート（右下へ斜め）→ 90度コーナー・ビクトリーコーナー（下）→ ホームストレートへ戻る。
# 図にあるオーバルコースと、東・西コースへの近道（連絡路）は、除いた。全長4,801m、幅員12〜15m（公式のコースガイド）。
MOTEGI_CIRCUIT = (
    (220, 392), (200, 365), (180, 338), (159, 311), (139, 283), (119, 256),
    (99, 229), (82, 200), (93, 169), (123, 155), (151, 170), (174, 195),
    (197, 220), (220, 245), (243, 270), (266, 295), (289, 320), (312, 344),
    (335, 369), (358, 394), (381, 419), (408, 438), (431, 415), (448, 386),
    (444, 353), (419, 329), (394, 307), (368, 285), (343, 262), (317, 240),
    (291, 218), (266, 196), (240, 173), (215, 151), (189, 129), (169, 103),
    (192, 83), (225, 75), (258, 67), (291, 59), (324, 54), (357, 60),
    (384, 80), (406, 106), (427, 132), (449, 158), (470, 185), (492, 211),
    (523, 223), (554, 212), (585, 200), (616, 212), (630, 241), (634, 275),
    (638, 309), (642, 343), (646, 376), (672, 392), (697, 370), (720, 345),
    (743, 320), (766, 295), (789, 270), (812, 244), (834, 219), (858, 195),
    (886, 205), (876, 234), (854, 261), (833, 287), (811, 313), (789, 339),
    (768, 365), (746, 392), (725, 418), (703, 444), (682, 470), (660, 497),
    (639, 523), (617, 549), (596, 575), (574, 602), (553, 628), (524, 631),
    (503, 605), (482, 578), (461, 551), (440, 526), (406, 521), (373, 518),
    (348, 541), (321, 528), (301, 501), (281, 474), (261, 447), (240, 420),
)

KART_COURSES: tuple[KartCourse, ...] = (
    KartCourse(
        id="suzuka-south",
        label="鈴鹿南コース",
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
    KartCourse(
        id="suzuka-circuit",
        label="鈴鹿サーキット",
        location="三重県鈴鹿市",
        length_m=5807,
        width_m=10,
        source_title="鈴鹿サーキット コースガイド（レーシングコース）",
        source_url="https://www.suzukacircuit.jp/course_s/",
        points=tuple(SUZUKA_CIRCUIT),
        width=26.0,
        ratio=0.35,
        stretch=3.0,
        crossings=1,
        rounds=8,
        gap_target=1.2,
        note="公式のコースガイドの図の線をトレースして、A3に収まる大きさにした形です。実際の全長は5,807m（4輪）、幅員は10〜16mです。"
        "実際は立体交差ですが、この形では、1か所が平らな交差点になっています。道幅は、toioが通れる幅にしたため、実際より広く、"
        "並走する道の間隔と、縦の長さを、引き延ばしています。",
    ),
    KartCourse(
        id="tsukuba-circuit",
        label="筑波サーキット",
        location="茨城県下妻市",
        length_m=2045,
        width_m=10,
        source_title="筑波サーキット公式サイト（日本オートスポーツセンター）",
        source_url="https://www.jasc.or.jp/",
        points=tuple(TSUKUBA_CIRCUIT),
        width=26.0,
        ratio=0.35,
        rounds=4,
        gap_target=1.2,
        note="コース図の線をトレースして、A3横に収まる向きに回し、大きさにした形です。実際の全長は2,045m（コース2000。4輪）、幅員は10〜15mです。"
        "道幅は、toioが通れる幅にしたため、実際より広くなっています。並走する道の間隔と、横の長さを、引き延ばしています。",
    ),
    KartCourse(
        id="mobility-resort-motegi",
        label="モビリティリゾートもてぎ",
        location="栃木県茂木町",
        length_m=4801,
        width_m=12,
        source_title="モビリティリゾートもてぎ コースガイド（レーシングコース）",
        source_url="https://www.mr-motegi.jp/course_m/",
        points=tuple(MOTEGI_CIRCUIT),
        width=26.0,
        ratio=0.35,
        rounds=4,
        gap_target=1.2,
        note="コース図の線をトレースして、A3に収まる大きさにした形です。実際の全長は4,801m（レーシングコース。フルコース）、幅員は12〜15mです。"
        "道幅は、toioが通れる幅にしたため、実際より広くなっています。並走する道の間隔を、引き延ばしています。",
    ),
)


def _tangents(p: np.ndarray) -> np.ndarray:
    t = np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)
    return t / np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)


def _crossing_pairs(p: np.ndarray) -> np.ndarray:
    """向きが大きく違う（交差している）点の組。並走する道の検査から除く。"""
    t = _tangents(p)
    return np.abs(t @ t.T) < CROSS_COS


def parallel_gap(points: np.ndarray, width: float, crossings: int = 0) -> float:
    """並走する道の中心線の、最小の間隔。弧の長さで、道幅の4倍より離れた2点の組だけを見る。道幅より小さいと、道が重なる。"""
    p = np.asarray(points, dtype=float)
    seg = np.linalg.norm(np.diff(np.vstack([p, p[0]]), axis=0), axis=1)
    s, total = np.r_[0.0, np.cumsum(seg)][:-1], float(seg.sum())
    d = np.linalg.norm(p[:, None, :] - p[None, :, :], axis=2)
    ds = np.abs(s[:, None] - s[None, :])
    ok = np.minimum(ds, total - ds) > 4.0 * width
    if crossings:
        ok &= ~_crossing_pairs(p)
    return float(np.where(ok, d, np.inf).min())


def _spread(p: np.ndarray, width: float, box: tuple[float, float, float, float], iters: int = 400, crossings: int = 0) -> np.ndarray:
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
        if crossings:
            near &= ~_crossing_pairs(p)  # 交差する所は、押し広げない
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


def _anchor_at(p0: np.ndarray, p: np.ndarray) -> np.ndarray:
    """曲線 ``p`` の各点に対応する、錨 ``p0`` 上の点（弧の長さの割合が同じ所）。"""

    def frac(q: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        seg = np.linalg.norm(np.diff(np.vstack([q, q[0]]), axis=0), axis=1)
        s = np.r_[0.0, np.cumsum(seg)]
        return s[:-1] / s[-1], s

    f, _ = frac(p)
    f0, _ = frac(p0)
    c, u = np.vstack([p0, p0[0]]), np.r_[f0, 1.0]
    return np.c_[np.interp(f, u, c[:, 0]), np.interp(f, u, c[:, 1])]


def _spread_anchored(p: np.ndarray, p0: np.ndarray, course: KartCourse, box: tuple[float, float, float, float], iters: int = 250) -> np.ndarray:
    """``_spread`` の、錨つきの版。繰り返しのたびに、基準を取り直さず、最初の形 ``p0`` へ、弱く引き戻す（形が、少しずつずれないように）。"""
    target = course.gap_target * course.width
    lo, hi = np.array(box[:2]), np.array(box[2:])
    for it in range(iters):
        seg = np.linalg.norm(np.diff(np.vstack([p, p[0]]), axis=0), axis=1)
        s, total = np.r_[0.0, np.cumsum(seg)][:-1], float(seg.sum())
        diff = p[:, None, :] - p[None, :, :]
        d = np.linalg.norm(diff, axis=2)
        ds = np.abs(s[:, None] - s[None, :])
        near = (np.minimum(ds, total - ds) > 4.0 * course.width) & (d < target)
        if course.crossings:
            near &= ~_crossing_pairs(p)
        if near.any():
            gap = np.where(near, (target - d) / np.maximum(d, 1e-9), 0.0)
            p = p + 0.3 * (diff * gap[:, :, None]).sum(axis=1) / np.maximum(near.sum(axis=1), 1)[:, None]
        p = p + course.anchor * (_anchor_at(p0, p) - p)
        p = 0.92 * p + 0.04 * (np.roll(p, 1, 0) + np.roll(p, -1, 0))
        p = np.clip(p, lo, hi)
        if it % 20 == 0:
            p = svg_layouts.resample(p, 2.0)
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
    """中心線の点（用紙 ``page`` に収まる大きさ。マットの中心に置く）を返す。

    形づくりは、鈴鹿サーキットの本コースで約1分かかる。同じコースは、1回だけ作って使い回す（呼び出し側が書き換えても、影響しないように、写しを返す）。
    """
    return _build_points_cached(course, page).copy()


@functools.lru_cache(maxsize=None)
def _build_points_cached(course: KartCourse, page: str) -> np.ndarray:
    raw = catmull_rom_closed(np.array(course.points, dtype=float), 16)
    raw[:, 1] *= -1.0  # 画像は下向きが正。シミュレーターは上向きが正
    aw, ah, margin = mat.page_fit_area(page)
    box_w, box_h = aw - 2 * margin - course.width, ah - 2 * margin - course.width
    bb = raw.max(axis=0) - raw.min(axis=0)
    sx = box_w / bb[0]
    sy = min(box_h / bb[1], course.stretch * sx)  # 縦は、余裕のある分だけ引き延ばす
    q = raw * np.array([sx, sy])
    if course.rounds:
        return _build_anchored(course, q, (box_w, box_h))
    p = svg_layouts.relax(svg_layouts.resample(q, 2.0), course.ratio * course.width)
    center = (p.max(axis=0) + p.min(axis=0)) / 2.0
    half = np.array([box_w, box_h]) / 2.0
    p = _spread(p, course.width, (center[0] - half[0], center[1] - half[1], center[0] + half[0], center[1] + half[1]), crossings=course.crossings)
    p = _smooth(p)
    return p - (p.max(axis=0) + p.min(axis=0)) / 2.0 + np.array(mat.MAT_CENTER)


def _build_anchored(course: KartCourse, q: np.ndarray, box_size: tuple[float, float]) -> np.ndarray:
    """細長く、道が詰まるコース（鈴鹿サーキットの本コース）の作り方。

    最初の形（用紙いっぱいに引き延ばした形）を錨にして、「並走する道の押し広げ」と「急な曲がりの丸め」を、交互に繰り返す。
    錨があるので、繰り返しても、元の特徴（ヘアピン・S字・スプーン・立体交差）が、崩れない。
    最後に、なめらかにして、用紙いっぱいに拡大する（特徴は、そのまま。並走する道の間隔と、曲がりの半径が、広がる）。
    """
    box_w, box_h = box_size
    p0 = svg_layouts.resample(q, 2.0)
    center = (p0.max(axis=0) + p0.min(axis=0)) / 2.0
    half = np.array([box_w, box_h]) / 2.0
    box = (center[0] - half[0], center[1] - half[1], center[0] + half[0], center[1] + half[1])
    p = p0.copy()
    for _ in range(course.rounds):
        p = _spread_anchored(p, p0, course, box)
        p = svg_layouts.relax(svg_layouts.resample(p, 2.0), course.ratio * course.width)
    p = _smooth(p, 100)
    p = (p - (p.max(axis=0) + p.min(axis=0)) / 2.0) * (np.array([box_w, box_h]) / (p.max(axis=0) - p.min(axis=0)))
    return p + np.array(mat.MAT_CENTER)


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
        "vehicle": benchmark.build("v9")["vehicle"],
    }


if __name__ == "__main__":
    PATH.write_text(json.dumps(build_collection(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"書き出しました: {PATH}")
