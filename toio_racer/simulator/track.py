"""コース定義。

コースは中心線（折れ線）とコース幅で表す。座標系はtoioの位置情報と同じ単位を使う。
内部では中心線を等間隔に再サンプリングし、弧長 ``s`` で位置を扱う。
"""

from __future__ import annotations

import json
from typing import Sequence

import numpy as np


def wrap_angle(angle):
    """角度を [-pi, pi) に正規化する。"""
    return (angle + np.pi) % (2.0 * np.pi) - np.pi


def _resample(points: np.ndarray, spacing: float, closed: bool) -> tuple[np.ndarray, float]:
    """折れ線を等間隔の点列にする。実際の間隔も返す。"""
    pts = np.vstack([points, points[:1]]) if closed else points
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    total = cum[-1]
    if total <= 0:
        raise ValueError("中心線の長さが0です")
    n = max(int(round(total / spacing)), 4)
    if closed:
        targets = np.linspace(0.0, total, n, endpoint=False)
        actual = total / n
    else:
        targets = np.linspace(0.0, total, n)
        actual = total / (n - 1)
    x = np.interp(targets, cum, pts[:, 0])
    y = np.interp(targets, cum, pts[:, 1])
    return np.stack([x, y], axis=1), actual


class Track:
    """中心線とコース幅で表されるコース。"""

    def __init__(
        self,
        centerline: Sequence[Sequence[float]],
        width: float,
        *,
        closed: bool = True,
        spacing: float = 5.0,
        track_id: str = "",
        name: str = "",
    ):
        pts = np.asarray(centerline, dtype=float)
        if pts.ndim != 2 or pts.shape[1] != 2 or len(pts) < 3:
            raise ValueError("centerlineは(N, 2)形式で3点以上が必要です")
        if width <= 0:
            raise ValueError("widthは正の値が必要です")
        self.width = float(width)
        self.closed = bool(closed)
        self.track_id = track_id
        self.name = name
        self.points, self.spacing = _resample(pts, spacing, self.closed)
        self.n = len(self.points)
        self.num_segments = self.n if self.closed else self.n - 1
        self.length = self.spacing * self.num_segments

        nxt = np.roll(self.points, -1, axis=0)
        self._seg_a = self.points[: self.num_segments]
        seg_vec = (nxt - self.points)[: self.num_segments]
        self._seg_len = np.linalg.norm(seg_vec, axis=1)
        self._seg_dir = seg_vec / self._seg_len[:, None]
        self._seg_heading = np.arctan2(self._seg_dir[:, 1], self._seg_dir[:, 0])

    @property
    def half_width(self) -> float:
        return self.width / 2.0

    def project(self, pos, hint: int | None = None, window: int = 6):
        """位置を中心線へ射影する。

        ``hint`` に前回の区間番号を渡すと、その近傍だけを探索して高速になる。
        戻り値は ``(s, lateral, heading, segment)``。
        ``lateral`` は進行方向に対して左が正の符号付き距離。
        """
        pos = np.asarray(pos, dtype=float)
        if hint is None:
            cand = np.arange(self.num_segments)
        else:
            cand = hint + np.arange(-window, window + 1)
            if self.closed:
                cand = np.unique(cand % self.num_segments)
            else:
                cand = cand[(cand >= 0) & (cand < self.num_segments)]
        a = self._seg_a[cand]
        u = self._seg_dir[cand]
        rel = pos - a
        t = np.clip(np.einsum("ij,ij->i", rel, u), 0.0, self._seg_len[cand])
        diff = pos - (a + u * t[:, None])
        k = int(np.argmin(np.einsum("ij,ij->i", diff, diff)))
        seg = int(cand[k])
        dist = float(np.hypot(diff[k, 0], diff[k, 1]))
        cross = u[k, 0] * rel[k, 1] - u[k, 1] * rel[k, 0]
        lateral = dist if cross >= 0 else -dist
        s = (seg + t[k] / self._seg_len[seg]) * self.spacing
        return s, lateral, float(self._seg_heading[seg]), seg

    def progress_delta(self, s_prev: float, s_new: float) -> float:
        """弧長の変化量。周回コースでは一周の境界をまたいでも連続になる。"""
        d = s_new - s_prev
        if self.closed:
            d = (d + self.length / 2.0) % self.length - self.length / 2.0
        return d

    def points_at(self, s) -> np.ndarray:
        """弧長 ``s``（スカラーまたは配列）の中心線上の座標を返す。"""
        s = np.atleast_1d(np.asarray(s, dtype=float))
        s = np.mod(s, self.length) if self.closed else np.clip(s, 0.0, self.length)
        f = s / self.spacing
        i = np.minimum(np.floor(f).astype(int), self.num_segments - 1)
        frac = (f - i)[:, None]
        j = (i + 1) % self.n
        return self.points[i] * (1.0 - frac) + self.points[j] * frac

    def bend_ahead(self, s: float, dist: float) -> float:
        """弧長 ``s`` から ``dist`` 先までの、進む向きの変化の合計（ラジアン、絶対値の和）。

        真っすぐなら0、半径 ``r`` の円弧なら ``dist / r``。先の曲がり具合を測るのに使う（#171）。
        """
        return self._bend(s, dist, signed=False)

    def signed_bend_ahead(self, s: float, dist: float) -> float:
        """``bend_ahead`` の、向きの符号つき版。左へ曲がるなら正、右なら負（コースの左側が、横方向のずれ ``lateral`` の正）。

        曲がりの内側が、どちら側かを知るのに使う（#179）。S字では、打ち消し合うので、見る距離を短くする。
        """
        return self._bend(s, dist, signed=True)

    def _bend(self, s: float, dist: float, *, signed: bool) -> float:
        if dist <= 0:
            return 0.0
        h = self._seg_heading
        dh = wrap_angle(np.roll(h, -1) - h)  # 区間 i と i+1 の間の向きの変化（左が正）
        if not signed:
            dh = np.abs(dh)
        first = int(np.floor((s % self.length if self.closed else min(max(s, 0.0), self.length)) / self.spacing))
        n = max(1, int(np.ceil(dist / self.spacing)))
        idx = np.arange(first, first + n)
        if self.closed:
            idx = idx % self.num_segments
        else:
            idx = idx[idx < self.num_segments - 1]
        return float(dh[idx].sum()) if idx.size else 0.0

    def heading_at(self, s: float) -> float:
        s = s % self.length if self.closed else min(max(s, 0.0), self.length)
        i = min(int(s // self.spacing), self.num_segments - 1)
        return float(self._seg_heading[i])

    def min_radius(self) -> float:
        """中心線の最小曲率半径。"""
        h = self._seg_heading
        dh = np.abs(wrap_angle(np.roll(h, -1) - h))
        if not self.closed:
            dh = dh[:-1]
        kappa = dh / self.spacing
        return float(1.0 / max(kappa.max(), 1e-9))

    def min_separation(self) -> float:
        """弧長で十分離れた2点間の最小距離。コース同士の接近・重なりの検出に使う。"""
        idx = np.arange(self.n)
        d = np.linalg.norm(self.points[:, None, :] - self.points[None, :, :], axis=2)
        gap = np.abs(idx[:, None] - idx[None, :])
        if self.closed:
            gap = np.minimum(gap, self.n - gap)
        far = gap * self.spacing > 2.0 * self.width
        return float(d[far].min()) if far.any() else float("inf")

    def to_dict(self) -> dict:
        h = float(np.degrees(self.heading_at(0.0)))
        return {
            "track_id": self.track_id,
            "name": self.name,
            "width": self.width,
            "closed": self.closed,
            "centerline": np.round(self.points, 2).tolist(),
            "start_position": {
                "x": round(float(self.points[0, 0]), 2),
                "y": round(float(self.points[0, 1]), 2),
                "angle": round(h, 2),
            },
        }

    @classmethod
    def from_dict(cls, d: dict, spacing: float = 5.0) -> "Track":
        return cls(
            d["centerline"],
            d["width"],
            closed=d.get("closed", False),
            spacing=spacing,
            track_id=d.get("track_id", ""),
            name=d.get("name", ""),
        )

    def save(self, path: str) -> None:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(self.to_dict(), f, ensure_ascii=False)

    @classmethod
    def load(cls, path: str) -> "Track":
        with open(path, encoding="utf-8") as f:
            return cls.from_dict(json.load(f))
