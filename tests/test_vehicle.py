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
