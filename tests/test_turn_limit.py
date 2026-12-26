"""旋回の限界（横方向の加速度の上限。#184）。"""

import math

import numpy as np

from toio_racer.simulator.vehicle import (
    DEFAULT_MAX_LATERAL_ACCEL, LEGACY_PARAMS, NO_STEERING_SLOWDOWN_PARAMS, UNLIMITED_TURN_PARAMS, Vehicle, VehicleParams,
)


def run(params, action, seconds=1.0, dt=0.02):
    v = Vehicle(params)
    v.reset(0.0, 0.0, 0.0)
    for _ in range(int(seconds / dt)):
        v.step(action, dt)
    return v


def test_既定は旋回の限界あり_旧い車両と制限なしの車両は制限なし():
    assert VehicleParams().max_lateral_accel == DEFAULT_MAX_LATERAL_ACCEL > 0
    assert UNLIMITED_TURN_PARAMS.max_lateral_accel == 0.0
    assert LEGACY_PARAMS.max_lateral_accel == 0.0


def test_速いまま急カーブに入ると曲がりきれず外へ膨らむ():
    # 右の車輪を速く、左を遅く: 速さ（平均）が高く、旋回も強い。運動学の最大の積は、約1,670
    action = [0.2, 1.0]  # 平均 0.6×253.6 ≒ 152、旋回 10.5rad/s → 積 ≒ 1,600 > 1,000
    limited = run(NO_STEERING_SLOWDOWN_PARAMS, action)
    free = run(UNLIMITED_TURN_PARAMS, action)
    assert limited.yaw_rate < free.yaw_rate  # 実際の旋回は、弱い
    # 限界ちょうどの旋回（積 = 上限）になる
    assert abs(limited.speed * limited.yaw_rate) <= DEFAULT_MAX_LATERAL_ACCEL + 1e-6
    assert math.isclose(abs(limited.speed * limited.yaw_rate), DEFAULT_MAX_LATERAL_ACCEL, rel_tol=1e-6)
    # 回転が足りないので、制限なしより、向きが変わらず、遠くへ進む（外へ膨らむ）
    assert abs(limited.theta) < abs(free.theta) or np.hypot(limited.x, limited.y) > np.hypot(free.x, free.y)


def test_遅ければ曲がれる_上限の内側は制限なしと同じ():
    action = [0.1, 0.3]  # 平均 0.2×253.6 ≒ 51、旋回 (0.2×253.6)/19.28 ≒ 2.6 → 積 ≒ 134 < 2300
    a, b = run(NO_STEERING_SLOWDOWN_PARAMS, action), run(UNLIMITED_TURN_PARAMS, action)
    assert (a.x, a.y, a.theta) == (b.x, b.y, b.theta)


def test_その場の旋回は制限されない():
    spin = run(VehicleParams(), [-1.0, 1.0], seconds=0.5)
    free = run(UNLIMITED_TURN_PARAMS, [-1.0, 1.0], seconds=0.5)
    assert math.isclose(spin.theta, free.theta)
    assert abs(spin.yaw_rate) > 20.0  # 約26rad/s。上限の割り算で、潰れていない


def test_後退でも同じ上限が効く():
    v = run(VehicleParams(), [-0.2, -1.0])
    assert abs(v.speed * v.yaw_rate) <= DEFAULT_MAX_LATERAL_ACCEL + 1e-6


def test_上限は設定で変えられる():
    strict = run(VehicleParams(max_lateral_accel=500.0, steering_min_speed_ratio=1.0), [0.2, 1.0])
    loose = run(VehicleParams(max_lateral_accel=5000.0, steering_min_speed_ratio=1.0), [0.2, 1.0])
    assert abs(strict.yaw_rate) < abs(loose.yaw_rate)


def test_既定の上限は運動学の最大より小さく_実際に効く():
    p = VehicleParams()
    kinematic_max = p.max_speed ** 2 / (2 * p.wheel_base)  # 片側の車輪だけ全速のときの、横方向の加速度（最大）
    assert 0 < DEFAULT_MAX_LATERAL_ACCEL < kinematic_max
