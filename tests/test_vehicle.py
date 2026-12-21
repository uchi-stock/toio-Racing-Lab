import numpy as np
import pytest

from toio_racer.simulator.vehicle import Vehicle, VehicleParams


def test_straight():
    v = Vehicle()
    v.reset(0, 0, 0)
    v.step([1, 1], 1.0)
    assert v.x == pytest.approx(100.0) and v.y == pytest.approx(0.0, abs=1e-9)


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
    assert v.x == pytest.approx(100.0)


def test_motor_lag_slows_response():
    v = Vehicle(VehicleParams(motor_lag=0.5))
    v.reset(0, 0, 0)
    v.step([1, 1], 0.05)
    assert 0 < v.speed < 20.0
