"""ランダムコース生成。

極座標の半径をフーリエ級数で揺らした閉曲線を作り、走行可能かを検査する。
曲線は原点まわりの星形なので自己交差しない。幅が広い箇所の重なりと曲率は検査で弾く。

学習・検証・評価のコースはシード範囲で分離する（同じシードは常に同じコース）。
"""

from __future__ import annotations

import numpy as np

from .track import Track

TRAIN_SEEDS = range(0, 10_000)
VALIDATION_SEEDS = range(10_000, 11_000)
TEST_SEEDS = range(20_000, 21_000)

MAT_CENTER = (250.0, 250.0)  # toio標準マットの中心付近
MAX_EXTENT = 360.0  # マットに収める最大寸法
MIN_RADIUS_RATIO = 0.8  # 中心線の最小曲率半径 / コース幅
MIN_SEPARATION_RATIO = 1.15  # 離れた区間どうしの中心線間距離 / コース幅


def _try_generate(rng: np.random.Generator, spacing: float) -> Track | None:
    width = rng.uniform(44.0, 70.0)
    base = rng.uniform(90.0, 150.0)
    complexity = rng.uniform(0.1, 1.0)
    aspect = rng.uniform(0.7, 1.4)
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


def generate_track(seed: int, *, spacing: float = 5.0, max_attempts: int = 500) -> Track:
    """シードからコースを生成する。同じシードなら同じコースを返す。"""
    rng = np.random.default_rng(seed)
    for _ in range(max_attempts):
        track = _try_generate(rng, spacing)
        if track is not None:
            track.track_id = f"gen_{seed}"
            track.name = f"Generated {seed}"
            return track
    raise RuntimeError(f"seed={seed}: 走行可能なコースを生成できませんでした")
