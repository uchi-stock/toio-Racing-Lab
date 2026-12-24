"""ランダムコース生成。

極座標の半径をフーリエ級数で揺らした閉曲線を作り、走行可能かを検査する。
曲線は原点まわりの星形なので自己交差しない。幅が広い箇所の重なりと曲率は検査で弾く。

学習・検証・評価のコースはシード範囲で分離する（同じシードは常に同じコース）。
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from functools import lru_cache

import numpy as np

from ..mat import MAT_CENTER, MAT_MARGIN, MAT_X, MAT_Y, a4_fit_area
from .layouts import catmull_rom_closed, turtle_closed
from . import kart_courses, svg_layouts
from .svg_layouts import FUJI_D, parse_path, resample
from .track import Track

TRAIN_SEEDS = range(0, 10_000)
VALIDATION_SEEDS = range(10_000, 11_000)
TEST_SEEDS = range(20_000, 21_000)

MAX_EXTENT = 360.0  # マットに収める最大寸法
MIN_RADIUS_RATIO = 0.8  # 中心線の最小曲率半径 / コース幅
MIN_SEPARATION_RATIO = 1.15  # 離れた区間どうしの中心線間距離 / コース幅


Range = tuple[float, float]
SHAPES = ("mixed", "oval", "s_curve", "hairpin", "chicane", "fuji_like", "driving_school_like", "tough", "suzuka_like", "any", "normal")
# fuji_like は、富士スピードウェイの形を元に、一部を変えた形（#117）。「any」には混ぜない（既存のシードの結果を変えないため）
# shape="any" は、シードごとに、次の型のどれかにする（型を混ぜて学習するため。#99）。急な曲がりは、ヘアピン・シケイン・S字で出る
ANY_SHAPES = ("mixed", "oval", "s_curve", "hairpin", "chicane")
# 難しい用（#232）。富士のような、左右のカーブ・ヘアピン・切り返しだけを、シードごとに入れ替える。
# 教習所風（直角に近い角の連続。#297）も混ぜる。固定の教習所そのものは、評価用のまま学習に出さない
TOUGH_SHAPES = ("fuji_like", "hairpin", "chicane", "driving_school_like")
# normal は、学習画面の「ふつう」（#338）。型ではなく、3つの条件（NORMAL_MIX）を、シードごとに入れ替える


@dataclass(frozen=True)
class CourseConditions:
    """コース条件。各項目は（最小, 最大）の範囲で、範囲の中でランダムに生成する。

    既定値は、これまでの生成器の範囲と同じ（同じシードなら同じコースになる）。
    """

    width: Range = (44.0, 70.0)  # コース幅
    size: Range = (90.0, 150.0)  # コースの大きさ（基準の半径）
    complexity: Range = (0.1, 1.0)  # 複雑さ（大きいほど曲がりくねる）
    aspect: Range = (0.7, 1.4)  # 横長さ（横 / 縦）
    shape: str = "mixed"  # コースの型: mixed / oval / s_curve / hairpin / chicane / fuji_like（富士風）/ driving_school_like（教習所風）
    fit_mat: bool = False  # 公式プレイマットに収める（路面を含めて、縁から余白を残す）
    fit_a4: bool = False  # A4（横）1枚に、実寸で印刷できる大きさに収める（#47）。マットの中心に置く
    # 曲がりの下限（中心線の最小曲率半径 / コース幅）。小さいほど、急な曲がりのコースも作る。既定は、これまでと同じ（#99）。
    # 富士・教習所（固定コース）は、約0.4〜0.5
    min_radius_ratio: float = MIN_RADIUS_RATIO

    def validate(self) -> "CourseConditions":
        """走行不能・不正な条件は、理由を付けて拒否する。"""
        names = {"width": "コース幅", "size": "コースの大きさ", "complexity": "複雑さ", "aspect": "横長さ"}
        for key, label in names.items():
            lo, hi = getattr(self, key)
            if lo > hi:
                raise ValueError(f"{label}の範囲が逆です（最小 {lo} > 最大 {hi}）")
            if lo < 0 or (key != "complexity" and lo == 0):
                raise ValueError(f"{label}は正の値にしてください（最小 {lo}）")
        if self.shape not in SHAPES:
            raise ValueError(f"コースの型は {', '.join(SHAPES)} のどれかを指定してください: {self.shape!r}")
        if self.shape in ("fuji_like", "tough"):  # tough は、富士風も選ぶので、同じ条件を守る
            area_w, area_h, _ = _fit_area(self)
            longest = max(area_w, area_h) if (self.fit_mat or self.fit_a4) else MAX_EXTENT
            radius = self.min_radius_ratio * self.width[1]
            if radius > FUJI_LIKE_MAX_RADIUS_FRAC * longest:
                raise ValueError(
                    f"fuji_like は、細い道向けです。曲がりの下限（幅 × min_radius_ratio = {radius:.1f}）が大きすぎます。"
                    "幅を狭くするか、min_radius_ratio を下げてください（例: width=12-20 min_radius_ratio=0.4 fit_a4=true）"
                )
        if self.shape == "normal" and self != PRESETS["normal"]:  # 混ぜる3つの条件は決まっている。黙って無視せず、断る
            raise ValueError(
                "ふつう（normal）は、決まった3つの条件を混ぜるため、幅などの細かい条件は、一緒に指定できません。"
                "細かく決めるときは、易しい（easy）か標準（standard）を元にしてください"
            )
        if not 0.2 <= self.min_radius_ratio <= 3.0:
            raise ValueError(f"曲がりの下限（min_radius_ratio）は 0.2〜3.0 で指定してください: {self.min_radius_ratio}")
        longest = self.size[1] * max(1.0, self.aspect[1])
        if self.min_radius_ratio * self.width[0] > longest:
            raise ValueError(
                f"コース幅（最小 {self.width[0]}）に対して、コースが小さすぎます。"
                f"幅を狭くするか、コースの大きさ（最大 {self.size[1]}）を大きくしてください"
            )
        if self.fit_mat or self.fit_a4:
            area_w, area_h, margin = _fit_area(self)
            limit = (area_h - 2 * margin) / 2.0
            if self.width[1] > limit:
                target = "A4" if self.fit_a4 else "プレイマット"
                raise ValueError(
                    f"コース幅（最大 {self.width[1]}）が、{target}に対して広すぎます（{limit:.0f}以下）"
                )
        if self.width[1] > MAX_EXTENT / 3.0:
            raise ValueError(f"コース幅（最大 {self.width[1]}）が広すぎます（{MAX_EXTENT / 3.0:.0f}以下）")
        return self

    def to_dict(self) -> dict:
        return {k: (v if isinstance(v, (str, bool, float)) else list(v)) for k, v in asdict(self).items()}

    @classmethod
    def from_dict(cls, data: dict) -> "CourseConditions":
        """``to_dict()`` で保存した条件を、元に戻す（範囲は、リストからタプルへ）。"""
        return cls(**{k: (tuple(v) if isinstance(v, list) else v) for k, v in data.items()}).validate()

    @classmethod
    def preset(cls, name: str) -> "CourseConditions":
        if name not in PRESETS:
            raise ValueError(f"難易度は {', '.join(PRESETS)} のどれかを指定してください: {name!r}")
        return PRESETS[name]

    @classmethod
    def parse(cls, items, base: "CourseConditions | None" = None) -> "CourseConditions":
        """``["width=40-60", "complexity=0.5-1.0"]`` の形で、範囲を上書きする。"""
        values = asdict(base or cls())
        for item in items:
            key, _, raw = item.partition("=")
            if key not in values:
                raise ValueError(f"未知の条件です: {key}（{', '.join(values)}）")
            if key == "shape":
                values[key] = raw
                continue
            if key == "min_radius_ratio":
                try:
                    values[key] = float(raw)
                except ValueError:
                    raise ValueError(f"min_radius_ratio は数で指定してください: {item!r}") from None
                continue
            if key in ("fit_mat", "fit_a4"):
                if raw.lower() not in ("true", "false", "1", "0", "on", "off"):
                    raise ValueError(f"{key} は true / false で指定してください: {item!r}")
                values[key] = raw.lower() in ("true", "1", "on")
                continue
            lo, sep, hi = raw.partition("-")
            try:
                values[key] = (float(lo), float(hi if sep else lo))
            except ValueError:
                raise ValueError(f"範囲は 最小-最大 で指定してください: {item!r}") from None
        return cls(**{k: (v if isinstance(v, (str, bool, float)) else tuple(v)) for k, v in values.items()}).validate()


# 難易度の3段階。難しさの指標（最小の曲率半径 / 幅）の中央値は、易しい 約1.4、標準 約1.1、難しい 約0.9
# （小さいほど、幅に対してカーブがきつい）。固定コースの難易度の分け方と同じ考え方
PRESETS = {
    "easy": CourseConditions(width=(56.0, 70.0), size=(120.0, 150.0), complexity=(0.05, 0.25)),
    "standard": CourseConditions(width=(48.0, 62.0), size=(100.0, 140.0), complexity=(0.3, 0.6)),
    # 難しい（#232）: 富士のような、細い道・左右のカーブ・ヘアピン・切り返し。A4に収め、曲がりの下限は固定コースと同じ0.4
    "hard": CourseConditions(
        width=(14.0, 20.0), size=(90.0, 120.0), complexity=(0.7, 1.0), shape="tough", fit_a4=True, min_radius_ratio=0.4
    ),
    # 最難（#359）: 鈴鹿風。長い直線とヘアピンの連続。A3（公式プレイマット）に収める。学習用の形で、
    # コース集の鈴鹿（未知のコースとして評価に使う）とは別の形にする（SUZUKA_LIKE_MIN_GAP）
    "expert": CourseConditions(
        width=(14.0, 20.0), size=(90.0, 120.0), complexity=(0.7, 1.0), shape="suzuka_like", fit_mat=True, min_radius_ratio=0.4
    ),
}
# A4に収まる細い道（学習画面の、以前の選択肢）。標準を、A4に収め、曲がりの下限を固定コースと同じ0.4にしたもの
A4_TIGHT = replace(PRESETS["standard"], fit_a4=True, min_radius_ratio=0.4)
# ふつう（#338）: 易しい・標準・A4に収まる細い道を、シードごとに入れ替えて混ぜる（3分の1ずつ）
NORMAL_MIX = (PRESETS["easy"], PRESETS["standard"], A4_TIGHT)
# 範囲は、3つの条件を合わせた広さ（記録・表示用）。コースは、NORMAL_MIX のどれか1つの条件で作る
PRESETS["normal"] = CourseConditions(
    width=(48.0, 70.0), size=(100.0, 150.0), complexity=(0.05, 0.6), shape="normal", min_radius_ratio=0.4
)


def _fit_area(cond: "CourseConditions") -> tuple[float, float, float]:
    """収める範囲 ``(幅, 高さ, 縁からの余白)``（ユニット）。A4指定が優先。"""
    if cond.fit_a4:
        return a4_fit_area()
    return float(MAT_X[1] - MAT_X[0]), float(MAT_Y[1] - MAT_Y[0]), float(MAT_MARGIN)


def _fit_to_mat(pts: np.ndarray, width: float, cond: "CourseConditions | None" = None) -> np.ndarray | None:
    """中心線を、路面（幅）を含めて範囲（既定はマット。縁から余白を残す）に収まるまで縮小する。収まらないときは ``None``。"""
    area_w, area_h, margin = _fit_area(cond or CourseConditions(fit_mat=True))
    avail = np.array([area_w, area_h]) - 2 * margin - width
    if (avail <= 0).any():
        return None
    size = pts.max(axis=0) - pts.min(axis=0)
    return pts * min(1.0, float((avail / size).min()))


def _place(pts: np.ndarray, width: float, cond: "CourseConditions") -> np.ndarray | None:
    """大きさを調整して、マットの中心に置く。"""
    if cond.fit_mat or cond.fit_a4:
        pts = _fit_to_mat(pts, width, cond)
        if pts is None:
            return None
    else:
        extent = float((pts.max(axis=0) - pts.min(axis=0)).max())
        if extent > MAX_EXTENT:
            pts = pts * (MAX_EXTENT / extent)
    return pts + np.array(MAT_CENTER) - (pts.max(axis=0) + pts.min(axis=0)) / 2.0


def _try_generate(rng: np.random.Generator, spacing: float, cond: CourseConditions) -> Track | None:
    width = rng.uniform(*cond.width)
    base = rng.uniform(*cond.size)
    complexity = rng.uniform(*cond.complexity)
    aspect = rng.uniform(*cond.aspect)
    theta = np.linspace(0.0, 2.0 * np.pi, 720, endpoint=False)
    r = np.ones_like(theta)
    for k in range(2, 2 + int(rng.integers(2, 5))):
        amp = complexity * rng.uniform(0.05, 0.30) / np.sqrt(k - 1)
        r += amp * np.cos(k * theta + rng.uniform(0.0, 2.0 * np.pi))
    if r.min() < 0.4:
        return None
    pts = np.stack([base * r * np.cos(theta) * aspect, base * r * np.sin(theta)], axis=1)
    pts = _place(pts, width, cond)
    if pts is None:
        return None
    track = Track(pts, width, closed=True, spacing=spacing)
    if track.min_radius() < cond.min_radius_ratio * width:
        return None
    if track.min_separation() < MIN_SEPARATION_RATIO * width:
        return None
    return track


def _stadium(length: float, radius: float, step: float = 1.0) -> np.ndarray:
    """2本の直線と2つの半円でできた閉曲線（反時計回り）。直線の長さが ``length``、半円の半径が ``radius``。"""
    half = length / 2.0
    bottom = np.stack([np.arange(-half, half, step), np.full(int(np.ceil(length / step)), -radius)], axis=1)
    m = max(8, int(np.pi * radius / step))
    a = np.linspace(-np.pi / 2, np.pi / 2, m, endpoint=False)
    right = np.stack([half + radius * np.cos(a), radius * np.sin(a)], axis=1)
    top = np.stack([np.arange(half, -half, -step), np.full(int(np.ceil(length / step)), radius)], axis=1)
    b = np.linspace(np.pi / 2, 3 * np.pi / 2, m, endpoint=False)
    left = np.stack([-half + radius * np.cos(b), radius * np.sin(b)], axis=1)
    return np.vstack([bottom, right, top, left])


def _wave(pts: np.ndarray, x0: float, span: float, amp: float, mask: np.ndarray) -> None:
    """``x0`` から ``span`` の区間で、中心線に左右の切り返し（S字）を入れる。両端はなめらかにつなぐ。"""
    u = (pts[:, 0] - x0) / span
    inside = mask & (u > 0.0) & (u < 1.0)
    pts[inside, 1] += amp * 1.55 * np.sin(2 * np.pi * u[inside]) * np.sin(np.pi * u[inside]) ** 2


# 富士を元にした形（fuji_like）の、変え方（#117）。元の形から、必ず少し変わる
FUJI_LIKE_DEFORM = (0.03, 0.10)  # なめらかなゆがみの大きさ（コースの対角線に対する割合）
FUJI_LIKE_STRETCH = (0.8, 1.25)  # 縦・横を、別々に伸ばす倍率
FUJI_LIKE_TILT_DEG = 15.0  # 向きの小さな傾き（±）
# 曲がりの下限（コース幅 × min_radius_ratio）が、収める範囲の長辺のこの割合を超える条件は、富士の形を保てない（#117）
FUJI_LIKE_MAX_RADIUS_FRAC = 0.05


@lru_cache(maxsize=1)
def _fuji_base() -> np.ndarray:
    """元の富士の中心線（細かい折れ線）。読み込みは1回だけ（何度も作るため）。"""
    raw = parse_path(FUJI_D)
    raw[:, 1] *= -1.0  # SVGは下向きが正。シミュレーターは上向きが正
    diag = float(np.linalg.norm(raw.max(axis=0) - raw.min(axis=0)))
    base = resample(raw, diag / 360.0)
    base.setflags(write=False)
    return base


def _fuji_like_points(rng: np.random.Generator) -> np.ndarray:
    """富士の中心線を元に、シードごとに少しずつ変えた形（大きさは、このあと、マットに収める）。

    なめらかなゆがみ（法線方向の低い周波数の波）、縦横の別々の伸び縮み、小さな傾き、左右反転、走行方向の反転を入れる。
    """
    p = _fuji_base()
    diag = float(np.linalg.norm(p.max(axis=0) - p.min(axis=0)))
    tangent = np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], axis=1)
    u = np.linspace(0.0, 2.0 * np.pi, len(p), endpoint=False)
    wave = sum(rng.normal() / k * np.cos(k * u + rng.uniform(0.0, 2.0 * np.pi)) for k in range(1, 5))
    wave = wave / max(float(np.abs(wave).max()), 1e-9) * rng.uniform(*FUJI_LIKE_DEFORM) * diag
    p = p + normal * wave[:, None]
    p = p * np.array([rng.uniform(*FUJI_LIKE_STRETCH), rng.uniform(*FUJI_LIKE_STRETCH)])
    t = np.radians(rng.uniform(-FUJI_LIKE_TILT_DEG, FUJI_LIKE_TILT_DEG))
    p = p @ np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]]).T
    if rng.random() < 0.5:  # 左右反転
        p[:, 0] *= -1.0
    if rng.random() < 0.5:  # 走行方向の反転
        p = p[::-1]
    return p - (p.max(axis=0) + p.min(axis=0)) / 2.0


def _driving_school_like_points(rng: np.random.Generator, width: float, cond: CourseConditions) -> np.ndarray:
    """教習所風の形（#297）。四角形に近い外周に、クランクとS字を入れる。

    固定の教習所（評価用）そのものは使わず、直角に近い角が続く形の傾向だけを、
    シードごとに角の半径・クランクとS字の位置・辺の長さ・左右反転・走行方向を変えて作る。
    角の半径は、曲がりの下限（``min_radius_ratio``）を満たす範囲で、道幅に対して決める。
    """
    ratio = cond.min_radius_ratio
    r = width * rng.uniform(max(0.55, ratio * 1.1), max(0.85, ratio * 1.4))
    phi = rng.uniform(35.0, 60.0)  # S字の曲がり
    cmds = [
        ("S", width * rng.uniform(0.5, 2.5)),  # 上辺の前半
        ("A", r, -90.0), ("A", r, 90.0),  # クランク（直角に曲がって、直角に戻る段差）
        ("S", None),  # 上辺の続き（自動）
        ("A", r, -90.0),  # 右上
        ("S", None),  # 右辺（自動）
        ("A", r, -90.0),  # 右下
        ("S", width * rng.uniform(0.5, 2.5)),  # 下辺の前半
        ("A", r, -phi), ("A", r, phi),  # S字
        ("S", width * rng.uniform(2.0, 4.5)),  # 下辺の続き
        ("A", r, -90.0),  # 左下
        ("S", width * rng.uniform(1.5, 3.5)),  # 左辺
        ("A", r, -90.0),  # 左上
    ]
    pts = turtle_closed(cmds, step=2.0)
    if rng.random() < 0.5:  # 左右反転
        pts[:, 0] *= -1.0
    if rng.random() < 0.5:  # 走行方向の反転
        pts = pts[::-1]
    return pts


# 鈴鹿風の形（suzuka_like）の、変え方（#357）。鈴鹿サーキットの、押し広げ・丸めの途中の形に、種ごとの乱れを加える
SUZUKA_LIKE_ROUNDS = 2  # 押し広げ・丸めの繰り返し回数（本コースは8回。途中で止める）
SUZUKA_LIKE_DEFORM = (0.02, 0.06)  # なめらかなゆがみの大きさ（コースの対角線に対する割合）
SUZUKA_LIKE_STRETCH = (0.85, 1.2)  # 縦・横を、別々に伸ばす倍率
SUZUKA_LIKE_TILT_DEG = 10.0  # 向きの小さな傾き（±）
# 合格の基準（#358）。基準を満たさない形は、捨てて作り直す
SUZUKA_LIKE_MIN_GAP = 0.01
SUZUKA_LIKE_MIN_ATTEMPTS = 3000  # 作り直しの回数の下限
# 評価の公平さ: コース集の「鈴鹿サーキット」の最終の形との、形の違い（svg_layouts.shape_gap。対角線に対する割合）の下限。
# 学習用の形が、評価で見るコース集の形と、ほぼ同じになると、学習で見たコースで評価することになり、公平でなくなる。
# 種0〜19の実測は0.018〜0.025（コース集の形に対する、乱れ・伸び縮み・傾きの結果）。下限は、その最小の約半分にした。
# 小さすぎると、点の間隔のゆらぎ（約0.005。富士風の下限と同じ値）と区別できなくなるため、その2倍を下回らない値にした


@lru_cache(maxsize=1)
def _suzuka_base() -> np.ndarray:
    """鈴鹿サーキットの、押し広げ・丸めの途中の形（道幅を1とした単位）。最終の形（コース集）は使わない。読み込みは1回だけ。"""
    c = next(c for c in kart_courses.KART_COURSES if c.id == "suzuka-circuit")
    raw = catmull_rom_closed(np.array(c.points, dtype=float), 16)
    raw[:, 1] *= -1.0
    aw, ah, margin = _fit_area(CourseConditions(fit_mat=True))
    box_w, box_h = aw - 2 * margin - c.width, ah - 2 * margin - c.width
    bb = raw.max(axis=0) - raw.min(axis=0)
    sx = box_w / bb[0]
    sy = min(box_h / bb[1], c.stretch * sx)
    p0 = svg_layouts.resample(raw * np.array([sx, sy]), 2.0)
    center = (p0.max(axis=0) + p0.min(axis=0)) / 2.0
    half = np.array([box_w, box_h]) / 2.0
    box = (center[0] - half[0], center[1] - half[1], center[0] + half[0], center[1] + half[1])
    p = svg_layouts.relax(p0, c.ratio * c.width)
    for _ in range(SUZUKA_LIKE_ROUNDS):
        p = kart_courses._spread_anchored(p, p0, c, box, iters=60)
        p = svg_layouts.relax(svg_layouts.resample(p, 2.0), c.ratio * c.width)
    base = (p - (p.max(axis=0) + p.min(axis=0)) / 2.0) / c.width
    base.setflags(write=False)
    return base


def _suzuka_like_points(rng: np.random.Generator, width: float) -> np.ndarray:
    """鈴鹿サーキットの途中の形を元に、シードごとに少しずつ変えた形（大きさは、このあと、収める）。

    なめらかなゆがみ（法線方向の低い周波数の波）、縦横の別々の伸び縮み、小さな傾き、左右反転、走行方向の反転を入れる。
    """
    p = _suzuka_base() * width
    diag = float(np.linalg.norm(p.max(axis=0) - p.min(axis=0)))
    tangent = np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], axis=1)
    u = np.linspace(0.0, 2.0 * np.pi, len(p), endpoint=False)
    wave = sum(rng.normal() / k * np.cos(k * u + rng.uniform(0.0, 2.0 * np.pi)) for k in range(1, 5))
    wave = wave / max(float(np.abs(wave).max()), 1e-9) * rng.uniform(*SUZUKA_LIKE_DEFORM) * diag
    p = p + normal * wave[:, None]
    p = p * np.array([rng.uniform(*SUZUKA_LIKE_STRETCH), rng.uniform(*SUZUKA_LIKE_STRETCH)])
    t = np.radians(rng.uniform(-SUZUKA_LIKE_TILT_DEG, SUZUKA_LIKE_TILT_DEG))
    p = p @ np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]]).T
    if rng.random() < 0.5:
        p[:, 0] *= -1.0
    if rng.random() < 0.5:
        p = p[::-1]
    return p - (p.max(axis=0) + p.min(axis=0)) / 2.0


def _shape_points(rng: np.random.Generator, cond: CourseConditions, width: float, base: float, aspect: float):
    """コースの型ごとの中心線（原点まわり）。"""
    shape = cond.shape
    t = np.linspace(0.0, 2.0 * np.pi, 720, endpoint=False)
    if shape == "fuji_like":
        return _fuji_like_points(rng)
    if shape == "driving_school_like":
        return _driving_school_like_points(rng, width, cond)
    if shape == "suzuka_like":
        return _suzuka_like_points(rng, width)
    if shape == "oval":  # 楕円
        return np.stack([base * aspect * np.cos(t), base * np.sin(t)], axis=1)
    if shape == "s_curve":  # 長い直線2本が、どちらもゆるいS字にうねる
        length = base * rng.uniform(1.8, 2.4)
        pts = _stadium(length, width * rng.uniform(1.2, 1.7))
        _wave(pts, -length / 2.0, length, width * rng.uniform(0.2, 0.4), np.ones(len(pts), dtype=bool))
        return pts
    radius = width * rng.uniform(0.95, 1.25)
    if shape == "hairpin":  # 長い直線と、きついUターン2つ
        pts = _stadium(base * rng.uniform(1.4, 2.0), radius)
        return pts
    if shape == "chicane":  # 直線の途中に、左右の切り返しを1つ入れる
        length = base * rng.uniform(1.8, 2.4)
        pts = _stadium(length, radius * rng.uniform(1.3, 1.8))
        amp = width * rng.uniform(0.35, 0.6)
        span = width * rng.uniform(6.5, 9.0)
        low = pts[:, 1] < -(pts[:, 1].max() - 1e-6) + 1.0  # 下側の直線
        _wave(pts, -span / 2.0, span, amp, low)
        return pts
    raise ValueError(shape)


def _try_shape(rng: np.random.Generator, spacing: float, cond: CourseConditions) -> Track | None:
    width = rng.uniform(*cond.width)
    base = rng.uniform(*cond.size)
    aspect = rng.uniform(*cond.aspect)
    pts = _shape_points(rng, cond, width, base, aspect)
    pts = _place(pts, width, cond)
    if pts is None:
        return None
    if cond.shape == "fuji_like":
        # 形は、丸めて変えない（丸めると、富士の特徴のヘアピン・S字が潰れて、ただの輪になる）。代わりに、いちばん急な曲がりに
        # 合わせて、道幅を狭める。狭めても、条件の幅の下限に届かない（急すぎる）形は、捨てて作り直す
        radius = Track(pts, width, closed=True, spacing=spacing).min_radius()
        width = min(width, radius / (cond.min_radius_ratio * 1.02))
        if width < cond.width[0]:
            return None
    track = Track(pts, width, closed=True, spacing=spacing)
    if track.min_radius() < cond.min_radius_ratio * width:
        return None
    # 鈴鹿風は、立体交差が、平面では1か所の交差点になる。交差点は除いて、並走する道の間隔だけを見る
    if cond.shape == "suzuka_like":
        return track if _suzuka_like_ok(track, cond) else None
    if track.min_separation() < MIN_SEPARATION_RATIO * width:
        return None
    return track


@lru_cache(maxsize=1)
def _suzuka_final() -> np.ndarray:
    """コース集の「鈴鹿サーキット」の最終の形（評価で見る形）。公平さの検証用。"""
    points = kart_courses.build_points(next(c for c in kart_courses.KART_COURSES if c.id == "suzuka-circuit"))
    points.setflags(write=False)
    return points


def _suzuka_like_ok(track: Track, cond: CourseConditions) -> bool:
    """鈴鹿風の合格の基準: A3（公式プレイマット）に路面ごと収まる・並走する道の間隔が ``GAP_TARGET`` 以上・
    曲がりの半径が条件の下限以上（呼び出し側で確認済み）・コース集の鈴鹿とは別の形。立体交差の交差点は除いて、間隔を見る。"""
    area_w, area_h, margin = _fit_area(CourseConditions(fit_mat=True))
    size = track.points.max(axis=0) - track.points.min(axis=0)
    if size[0] + track.width > area_w - 2 * margin + 1e-6 or size[1] + track.width > area_h - 2 * margin + 1e-6:
        return False
    if kart_courses.parallel_gap(track.points, track.width, crossings=1) < kart_courses.GAP_TARGET * track.width:
        return False
    return svg_layouts.shape_gap(track.points, _suzuka_final()) >= SUZUKA_LIKE_MIN_GAP


def generate_track(
    seed: int,
    *,
    spacing: float = 5.0,
    max_attempts: int = 500,
    conditions: CourseConditions | None = None,
) -> Track:
    """シードからコースを生成する。同じ条件とシードなら、同じコースを返す。"""
    cond = (conditions or CourseConditions()).validate()
    if cond.shape == "normal":
        cond = NORMAL_MIX[seed % len(NORMAL_MIX)]
    elif cond.shape == "any":
        cond = replace(cond, shape=ANY_SHAPES[seed % len(ANY_SHAPES)])
    elif cond.shape == "tough":
        cond = replace(cond, shape=TOUGH_SHAPES[seed % len(TOUGH_SHAPES)])
    rng = np.random.default_rng(seed)
    if cond.shape == "suzuka_like":  # 基準が厳しく、合格するのは約0.2〜10%（種0〜19の実測。最大で約700回）。余裕を持って増やす
        max_attempts = max(max_attempts, SUZUKA_LIKE_MIN_ATTEMPTS)
    for _ in range(max_attempts):
        track = (_try_generate if cond.shape == "mixed" else _try_shape)(rng, spacing, cond)
        if track is not None:
            track.track_id = f"gen_{seed}"
            track.name = f"Generated {seed}" if cond.shape == "mixed" else f"{cond.shape} {seed}"
            return track
    raise RuntimeError(
        f"seed={seed}: 走行可能なコースを生成できませんでした。条件 {cond.to_dict()} を緩めてください"
        "（幅を狭くする、コースを大きくする、複雑さを下げる）"
    )
