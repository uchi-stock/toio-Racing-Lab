"""Pure Pursuit制御。

コース上の少し先の目標点を追いかける従来方式。強化学習の比較基準（ベースライン）に使う。
"""

from __future__ import annotations

import numpy as np

from ..simulator.track import Track, wrap_angle
from ..simulator.vehicle import VehicleParams


class PurePursuit:
    def __init__(
        self,
        track: Track,
        params: VehicleParams | None = None,
        *,
        lookahead_min: float = 30.0,
        lookahead_gain: float = 0.35,
        speed_ratio: float = 0.7,
        curve_slowdown: float = 40.0,
    ):
        self.track = track
        self.params = params or VehicleParams()
        self.lookahead_min = lookahead_min
        self.lookahead_gain = lookahead_gain
        self.speed_ratio = speed_ratio
        self.curve_slowdown = curve_slowdown
        self._seg: int | None = None

    def reset(self) -> None:
        self._seg = None

    def plan(self, x: float, y: float, theta: float, speed: float) -> tuple[float, float, float]:
        """目標の速さ ``v``、曲率 ``kappa``、目標点への角度 ``alpha`` を返す。"""
        pos = np.array([x, y])
        s, _, _, self._seg = self.track.project(pos, hint=self._seg)
        ld = max(self.lookahead_min, self.lookahead_gain * abs(speed))
        target = self.track.points_at(s + ld)[0]
        dx, dy = target - pos
        dist = max(float(np.hypot(dx, dy)), 1e-6)
        alpha = float(wrap_angle(np.arctan2(dy, dx) - theta))
        kappa = 2.0 * np.sin(alpha) / dist
        v = self.params.max_speed * self.speed_ratio / (1.0 + self.curve_slowdown * abs(kappa))
        if abs(alpha) > np.pi / 2:  # 目標が後ろ側: ほぼ旋回だけする
            v *= 0.2
        return v, float(kappa), alpha

    def action(self, x: float, y: float, theta: float, speed: float) -> np.ndarray:
        """現在の位置・向き・速度から ``[left, right]``（各-1.0〜1.0）を返す。"""
        v, kappa, _ = self.plan(x, y, theta, speed)
        w = v * kappa
        half = w * self.params.wheel_base / 2.0
        v_l, v_r = v - half, v + half
        scale = max(abs(v_l), abs(v_r)) / self.params.max_speed
        if scale > 1.0:
            v_l, v_r = v_l / scale, v_r / scale
        return np.array([v_l, v_r]) / self.params.max_speed


class DiscretePurePursuit(PurePursuit):
    """選択式の操作で動かすPure Pursuit。

    連続値の計画（目標の速さ・曲率）を、用意された操作のうち最も近いものに丸める。
    目標点が大きく横にずれているときは、その場で90度旋回する。
    """

    def __init__(self, track: Track, params: VehicleParams | None = None, action_set=None, **kwargs):
        super().__init__(track, params, **kwargs)
        from ..environment.actions import ActionSet

        self.action_set = action_set or ActionSet()
        self.turn_threshold = np.radians(70.0)
        self._curv = self.action_set.curve_curvatures(self.params.wheel_base)
        # 操作の並び: 前進3, 左右旋回2, 左カーブ3, 右カーブ3（actions.pyと同じ）
        self._n_forward = len(self.action_set.forward_speeds)
        self._turn_left = self._n_forward
        self._turn_right = self._n_forward + 1
        self._curve_left = self._n_forward + 2
        self._curve_right = self._curve_left + len(self._curv)

    def action_index(self, x: float, y: float, theta: float, speed: float) -> int:
        v, kappa, alpha = self.plan(x, y, theta, speed)
        if abs(alpha) > self.turn_threshold:
            return self._turn_left if alpha > 0 else self._turn_right
        options = np.array([0.0] + self._curv)
        k = int(np.argmin(np.abs(abs(kappa) - options)))
        if k == 0:
            speeds = np.array(self.action_set.forward_speeds)
            return int(np.argmin(np.abs(speeds - v / self.params.max_speed)))
        base = self._curve_left if kappa > 0 else self._curve_right
        return base + (k - 1)
