"""ランダムコース生成。

極座標の半径をフーリエ級数で揺らした閉曲線を作り、走行可能かを検査する。
曲線は原点まわりの星形なので自己交差しない。幅が広い箇所の重なりと曲率は検査で弾く。

学習・検証・評価のコースはシード範囲で分離する（同じシードは常に同じコース）。
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np

from .track import Track

TRAIN_SEEDS = range(0, 10_000)
VALIDATION_SEEDS = range(10_000, 11_000)
TEST_SEEDS = range(20_000, 21_000)

MAT_CENTER = (250.0, 250.0)  # toio標準マットの中心付近
MAX_EXTENT = 360.0  # マットに収める最大寸法
MIN_RADIUS_RATIO = 0.8  # 中心線の最小曲率半径 / コース幅
MIN_SEPARATION_RATIO = 1.15  # 離れた区間どうしの中心線間距離 / コース幅


Range = tuple[float, float]


@dataclass(frozen=True)
class CourseConditions:
    """コース条件。各項目は（最小, 最大）の範囲で、範囲の中でランダムに生成する。

    既定値は、これまでの生成器の範囲と同じ（同じシードなら同じコースになる）。
    """

    width: Range = (44.0, 70.0)  # コース幅
    size: Range = (90.0, 150.0)  # コースの大きさ（基準の半径）
    complexity: Range = (0.1, 1.0)  # 複雑さ（大きいほど曲がりくねる）
    aspect: Range = (0.7, 1.4)  # 横長さ（横 / 縦）

    def validate(self) -> "CourseConditions":
        """走行不能・不正な条件は、理由を付けて拒否する。"""
        names = {"width": "コース幅", "size": "コースの大きさ", "complexity": "複雑さ", "aspect": "横長さ"}
        for key, label in names.items():
            lo, hi = getattr(self, key)
            if lo > hi:
                raise ValueError(f"{label}の範囲が逆です（最小 {lo} > 最大 {hi}）")
            if lo < 0 or (key != "complexity" and lo == 0):
                raise ValueError(f"{label}は正の値にしてください（最小 {lo}）")
        longest = self.size[1] * max(1.0, self.aspect[1])
        if MIN_RADIUS_RATIO * self.width[0] > longest:
            raise ValueError(
                f"コース幅（最小 {self.width[0]}）に対して、コースが小さすぎます。"
                f"幅を狭くするか、コースの大きさ（最大 {self.size[1]}）を大きくしてください"
            )
        if self.width[1] > MAX_EXTENT / 3.0:
            raise ValueError(f"コース幅（最大 {self.width[1]}）が広すぎます（{MAX_EXTENT / 3.0:.0f}以下）")
        return self

    def to_dict(self) -> dict:
        return {k: list(v) for k, v in asdict(self).items()}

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
            lo, sep, hi = raw.partition("-")
            try:
                values[key] = (float(lo), float(hi if sep else lo))
            except ValueError:
                raise ValueError(f"範囲は 最小-最大 で指定してください: {item!r}") from None
        return cls(**{k: tuple(v) for k, v in values.items()}).validate()


# 難易度の3段階。難しさの指標（最小の曲率半径 / 幅）の中央値は、易しい 約1.4、標準 約1.1、難しい 約0.9
# （小さいほど、幅に対してカーブがきつい）。固定コースの難易度の分け方と同じ考え方
PRESETS = {
    "easy": CourseConditions(width=(56.0, 70.0), size=(120.0, 150.0), complexity=(0.05, 0.25)),
    "standard": CourseConditions(width=(48.0, 62.0), size=(100.0, 140.0), complexity=(0.3, 0.6)),
    "hard": CourseConditions(width=(60.0, 70.0), size=(90.0, 120.0), complexity=(0.7, 1.0)),
}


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
    extent = float((pts.max(axis=0) - pts.min(axis=0)).max())
    if extent > MAX_EXTENT:
        pts *= MAX_EXTENT / extent
    pts += np.array(MAT_CENTER) - (pts.max(axis=0) + pts.min(axis=0)) / 2.0
    track = Track(pts, width, closed=True, spacing=spacing)
    if track.min_radius() < MIN_RADIUS_RATIO * width:
        return None
    if track.min_separation() < MIN_SEPARATION_RATIO * width:
        return None
    return track


def generate_track(
    seed: int,
    *,
    spacing: float = 5.0,
    max_attempts: int = 500,
    conditions: CourseConditions | None = None,
) -> Track:
    """シードからコースを生成する。同じ条件とシードなら、同じコースを返す。"""
    cond = (conditions or CourseConditions()).validate()
    rng = np.random.default_rng(seed)
    for _ in range(max_attempts):
        track = _try_generate(rng, spacing, cond)
        if track is not None:
            track.track_id = f"gen_{seed}"
            track.name = f"Generated {seed}"
            return track
    raise RuntimeError(
        f"seed={seed}: 走行可能なコースを生成できませんでした。条件 {cond.to_dict()} を緩めてください"
        "（幅を狭くする、コースを大きくする、複雑さを下げる）"
    )
