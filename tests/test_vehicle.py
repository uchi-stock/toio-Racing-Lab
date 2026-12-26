import math

import numpy as np
import pytest

from toio_racer import mat
from toio_racer.simulator.vehicle import Vehicle, VehicleParams


def test_default_params_are_the_real_toio():
    """既定の車両は、toio コア キューブの実寸（docs/toio-specs.md）。"""
    p = VehicleParams()
    assert p.wheel_base * mat.MM_PER_UNIT == pytest.approx(26.6)
    assert p.max_speed * mat.MM_PER_UNIT == pytest.approx(350.0)
    # その場回転の最高速度が、公式の1500度/秒と合う（誤差1%以内）
    assert math.degrees(2 * p.max_speed / p.wheel_base) == pytest.approx(1500.0, rel=0.01)


def test_straight():
    v = Vehicle()
    v.reset(0, 0, 0)
    v.step([1, 1], 1.0)
    assert v.x == pytest.approx(v.params.max_speed) and v.y == pytest.approx(0.0, abs=1e-9)


def test_pivot_in_place():
    v = Vehicle(VehicleParams(wheel_base=20.0, max_speed=100.0))
    v.reset(5, 5, 0)
    v.step([-0.1, 0.1], 0.1)
    assert v.x == pytest.approx(5.0) and v.y == pytest.approx(5.0)
    assert v.theta == pytest.approx((20.0 / 20.0) * 0.1)


def test_action_is_clipped():
    v = Vehicle()
    v.reset(0, 0, 0)
    v.step([5, 5], 1.0)
    assert v.x == pytest.approx(v.params.max_speed)


def test_motor_lag_slows_response():
    v = Vehicle(VehicleParams(motor_lag=0.5))
    v.reset(0, 0, 0)
    v.step([1, 1], 0.05)
    assert 0 < v.speed < 0.15 * v.params.max_speed


def test_steering_slowdown_straight_is_fastest():
    """走行制約（#563）: 直進が最も速く、ハンドルを切るほど遅くなる。"""
    speeds = []
    for left in (1.0, 0.8, 0.6, 0.4, 0.0):
        v = Vehicle()
        v.reset(0, 0, 0)
        v.step([left, 1.0], 0.1)
        speeds.append(v.speed)
    assert speeds == sorted(speeds, reverse=True)
    assert speeds[0] == pytest.approx(VehicleParams().max_speed)


def test_steering_slowdown_sharpest_is_one_fifth():
    """最も急なハンドル（片輪が止まる）では、速度は今の1/5になる（#563）。"""
    v = Vehicle(VehicleParams(max_lateral_accel=0.0))
    v.reset(0, 0, 0)
    v.step([0.0, 1.0], 0.1)
    # 制約が無ければ前進速度は最大速度の半分。その1/5
    assert v.speed == pytest.approx(v.params.max_speed / 2 * 0.2)


def test_steering_slowdown_keeps_turn_radius():
    """両輪を同じ割合で落とすため、曲がる半径（速度÷角速度）は変わらない（#563）。"""
    plain = Vehicle(VehicleParams(max_lateral_accel=0.0, steering_min_speed_ratio=1.0))
    slowed = Vehicle(VehicleParams(max_lateral_accel=0.0))
    for v in (plain, slowed):
        v.reset(0, 0, 0)
        v.step([0.4, 1.0], 0.1)
    assert slowed.speed < plain.speed
    assert slowed.speed / slowed.yaw_rate == pytest.approx(plain.speed / plain.yaw_rate)


def test_steering_slowdown_exempts_pivot():
    """その場の旋回は対象外（#563。コースアウト時のスピンも環境側の記録で、ここを通らない）。"""
    v = Vehicle()
    v.reset(0, 0, 0)
    v.step([-0.1, 0.1], 0.1)
    assert v.theta == pytest.approx(0.2 * v.params.max_speed / v.params.wheel_base * 0.1)
