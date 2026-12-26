"""差動二輪の車両モデル。

左右の車輪速度を ``(v_L, v_R)``、車輪間距離を ``b`` とすると、
``v = (v_R + v_L) / 2``、``omega = (v_R - v_L) / b``。
角度は数学の標準（x軸が0、反時計回りが正）で扱う。実機との変換はハードウェア層で行う。

既定値は、toio コア キューブの実寸（docs/toio-specs.md）。車輪の間隔 26.6mm、最高速度 350mm/秒。
座標のユニットへの換算は、mat.MM_PER_UNIT（導出値。実機で確かめる: #40）。
旧い仮置きの値（車輪間距離26・最大速度100）は、``LEGACY_PARAMS``。固定コース v1・v2 の計測は、これで行った。

旋回の限界（#184）: 速さと旋回の速さ（角速度）の積＝横方向の加速度に、上限（``max_lateral_accel``）を置く。
上限を超える旋回は、できない。指令どおりに曲がれず、外へ膨らむ（速いまま急カーブに入ると、曲がりきれない）。
その場の旋回（速さがほぼ0）は、積が小さいので、制限されない。0は、制限なし（固定コース v3〜v6 の計測は、これで行った）。

走行制約（#563）: 直進が最も速く、ハンドルを切るほど遅くなる。左右の車輪速度の差の割合
（``|v_R - v_L| / (|v_R| + |v_L|)``。直進で0、片輪が止まる最も急なハンドルで1）に応じて、
両輪を同じ割合で落とす。最も急なハンドルでは、速度は今の ``steering_min_speed_ratio`` 倍
（既定0.2。1/5）になる。曲がる半径は変わらず、速さだけが落ちる。
その場の旋回（前進速度が0）は対象外で、コースアウト時のスピン（環境側で記録する動き）も変わらない。
1.0は、制限なし（固定コース v1〜v8・コース集 k1 の計測は、これで行った）。
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from ..mat import CUBE_MAX_SPEED_MM_S, CUBE_TREAD_MM, mm_to_units
from .track import wrap_angle


# 旋回の限界の仮置き（実機で測れたら、差し替える: #184・#40）。
# この車両は、運動学だけでも、横方向の加速度が約1,670（= 最高速度^2 / (2 × 車輪間距離)）を超えられない。
# それより大きい値では、上限が一度も効かない。そこで、固定コース（v6）でいちばん急なカーブ（半径およそ10ユニット≒14mm）を、
# 最高速度の約4割の速さ（≒101ユニット/秒）で、ぎりぎり曲がれる大きさにした: 101^2 / 10 ≒ 1,000。
# 半径40ユニット（オーバルの端）では、最高速度の約8割まで。直線と、ゆるいカーブは、最高速度のまま走れる。
DEFAULT_MAX_LATERAL_ACCEL = 1000.0


@dataclass(frozen=True)
class VehicleParams:
    wheel_base: float = mm_to_units(CUBE_TREAD_MM)  # 車輪間距離 [unit]（26.6mm ≒ 19.3）
    max_speed: float = mm_to_units(CUBE_MAX_SPEED_MM_S)  # 車輪の最大速度 [unit/s]（350mm/秒 ≒ 253.6）
    motor_lag: float = 0.0  # モーター応答の一次遅れ時定数 [s]。0で無効
    # 横方向の加速度の上限 [unit/s^2]。0で制限なし。既定は、仮置き（実機で測れたら差し替える: #40）
    max_lateral_accel: float = DEFAULT_MAX_LATERAL_ACCEL
    # 走行制約（#563）。最も急なハンドルでの速度の割合。1.0で制限なし
    steering_min_speed_ratio: float = 0.2


LEGACY_PARAMS = VehicleParams(wheel_base=26.0, max_speed=100.0, max_lateral_accel=0.0, steering_min_speed_ratio=1.0)  # 旧い仮置きの値（v1・v2の計測時）
UNLIMITED_TURN_PARAMS = VehicleParams(max_lateral_accel=0.0, steering_min_speed_ratio=1.0)  # 旋回の限界が無い、実寸の車両（v3〜v6の計測時）
NO_STEERING_SLOWDOWN_PARAMS = VehicleParams(steering_min_speed_ratio=1.0)  # 走行制約が無い、実寸の車両（v7・v8・k1の計測時）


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
        """実際の旋回の速さ [rad/s]。横方向の加速度の上限を超える分は、曲がれない（外へ膨らむ）。"""
        w = (self.v_r - self.v_l) / self.params.wheel_base
        limit = self.params.max_lateral_accel
        v = abs(self.speed)
        if limit > 0.0 and v > 1e-9:
            cap = limit / v
            return max(-cap, min(cap, w))
        return w

    def _apply_steering_slowdown(self) -> None:
        ratio = steering_speed_ratio(self.v_l, self.v_r, self.params.steering_min_speed_ratio)
        self.v_l *= ratio
        self.v_r *= ratio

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
        self._apply_steering_slowdown()
        v, w = self.speed, self.yaw_rate
        mid = self.theta + w * dt / 2.0
        self.x += v * np.cos(mid) * dt
        self.y += v * np.sin(mid) * dt
        self.theta = float(wrap_angle(self.theta + w * dt))


def steering_speed_ratio(v_l: float, v_r: float, min_ratio: float = 0.2) -> float:
    """走行制約（#563）の速度の割合。直進で1、最も急なハンドル（片輪が止まる）で ``min_ratio``。

    その場の旋回（前進速度が0）は対象外で、1を返す。コースアウト時のスピンも、ここを通らない。
    """
    denom = abs(v_l) + abs(v_r)
    if denom <= 1e-9 or abs(v_l + v_r) <= 1e-9 or min_ratio >= 1.0:
        return 1.0
    steer = abs(v_r - v_l) / denom  # 0（直進）〜1（最も急なハンドル）
    return 1.0 - (1.0 - min_ratio) * steer
