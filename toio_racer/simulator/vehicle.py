"""差動二輪の車両モデル。

左右の車輪速度を ``(v_L, v_R)``、車輪間距離を ``b`` とすると、
``v = (v_R + v_L) / 2``、``omega = (v_R - v_L) / b``。
角度は数学の標準（x軸が0、反時計回りが正）で扱う。実機との変換はハードウェア層で行う。

NOTE: 既定値（車輪間距離・最大速度）は仮置き。実機のキャリブレーション（Phase 5）で更新する。
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .track import wrap_angle


@dataclass(frozen=True)
class VehicleParams:
    wheel_base: float = 26.0  # 車輪間距離 [unit]
    max_speed: float = 100.0  # 車輪の最大速度 [unit/s]
    motor_lag: float = 0.0  # モーター応答の一次遅れ時定数 [s]。0で無効


class Vehicle:
    def __init__(self, params: VehicleParams | None = None):
        self.params = params or VehicleParams()
        self.x = self.y = self.theta = 0.0
        self.v_l = self.v_r = 0.0

    def reset(self, x: float, y: float, theta: float) -> None:
        self.x, self.y, self.theta = float(x), float(y), float(theta)
        self.v_l = self.v_r = 0.0

    @property
    def pos(self) -> np.ndarray:
        return np.array([self.x, self.y])

    @property
    def speed(self) -> float:
        """前進速度 [unit/s]。"""
        return (self.v_r + self.v_l) / 2.0

    @property
    def yaw_rate(self) -> float:
        return (self.v_r - self.v_l) / self.params.wheel_base

    def step(self, action, dt: float) -> None:
        """``action = [left, right]``（各-1.0〜1.0）で ``dt`` 秒進める。"""
        p = self.params
        target = np.clip(np.asarray(action, dtype=float), -1.0, 1.0) * p.max_speed
        if p.motor_lag > 0.0:
            k = 1.0 - np.exp(-dt / p.motor_lag)
            self.v_l += k * (target[0] - self.v_l)
            self.v_r += k * (target[1] - self.v_r)
        else:
            self.v_l, self.v_r = float(target[0]), float(target[1])
        v, w = self.speed, self.yaw_rate
        mid = self.theta + w * dt / 2.0
        self.x += v * np.cos(mid) * dt
        self.y += v * np.sin(mid) * dt
        self.theta = float(wrap_angle(self.theta + w * dt))
