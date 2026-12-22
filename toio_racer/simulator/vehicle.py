"""差動二輪の車両モデル。

左右の車輪速度を ``(v_L, v_R)``、車輪間距離を ``b`` とすると、
``v = (v_R + v_L) / 2``、``omega = (v_R - v_L) / b``。
角度は数学の標準（x軸が0、反時計回りが正）で扱う。実機との変換はハードウェア層で行う。

既定値は、toio コア キューブの実寸（docs/toio-specs.md）。車輪の間隔 26.6mm、最高速度 350mm/秒。
座標のユニットへの換算は、mat.MM_PER_UNIT（導出値。実機で確かめる: #40）。
旧い仮置きの値（車輪間距離26・最大速度100）は、``LEGACY_PARAMS``。固定コース v1・v2 の計測は、これで行った。
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..mat import CUBE_MAX_SPEED_MM_S, CUBE_TREAD_MM, mm_to_units
from .track import wrap_angle


@dataclass(frozen=True)
class VehicleParams:
    wheel_base: float = mm_to_units(CUBE_TREAD_MM)  # 車輪間距離 [unit]（26.6mm ≒ 19.3）
    max_speed: float = mm_to_units(CUBE_MAX_SPEED_MM_S)  # 車輪の最大速度 [unit/s]（350mm/秒 ≒ 253.6）
    motor_lag: float = 0.0  # モーター応答の一次遅れ時定数 [s]。0で無効


LEGACY_PARAMS = VehicleParams(wheel_base=26.0, max_speed=100.0)  # 旧い仮置きの値（v1・v2の計測時）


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
