"""観測（State）の生成。13次元、すべて -1〜1 に正規化。

| 次元 | 内容 |
| --- | --- |
| 0 | lateral_error: 中心線からの横方向の距離 / (コース幅/2)。左が正 |
| 1 | heading_error: コース方向 - 車両の向き（/ pi） |
| 2 | speed: 前進速度 / 最大速度 |
| 3-12 | lookahead 5点: 中心線上の前方 20/40/60/80/120 の点を車両座標系で表した(x, y) / 150 |

コースの絶対座標は使わない。現在位置から見た相対的な形状だけを渡す。
"""

from __future__ import annotations

import numpy as np

from ..simulator.track import Track, wrap_angle
from ..simulator.vehicle import Vehicle

LOOKAHEAD_DISTANCES = (20.0, 40.0, 60.0, 80.0, 120.0)
LOOKAHEAD_SCALE = 150.0
OBS_DIM = 3 + 2 * len(LOOKAHEAD_DISTANCES)


def build_observation(
    track: Track, vehicle: Vehicle, s: float, lateral: float, track_heading: float
) -> np.ndarray:
    obs = np.empty(OBS_DIM, dtype=np.float32)
    obs[0] = lateral / track.half_width
    obs[1] = wrap_angle(track_heading - vehicle.theta) / np.pi
    obs[2] = vehicle.speed / vehicle.params.max_speed
    targets = track.points_at(s + np.array(LOOKAHEAD_DISTANCES)) - vehicle.pos
    c, sn = np.cos(vehicle.theta), np.sin(vehicle.theta)
    local_x = c * targets[:, 0] + sn * targets[:, 1]
    local_y = -sn * targets[:, 0] + c * targets[:, 1]
    obs[3::2] = local_x / LOOKAHEAD_SCALE
    obs[4::2] = local_y / LOOKAHEAD_SCALE
    return np.clip(obs, -1.0, 1.0)
