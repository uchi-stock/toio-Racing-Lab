import math

import numpy as np
import pytest

from toio_racer import benchmark, mat
from toio_racer.simulator.vehicle import INERTIA_ACCEL_SECONDS, INERTIA_BRAKE_SECONDS, INERTIA_PARAMS, Vehicle, VehicleParams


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


DT = 0.05


def inertia_vehicle(throttle: float = 0.0) -> Vehicle:
    """慣性のある車両。``throttle`` の指令を3秒続けて、その速さになった状態で返す。"""
    v = Vehicle(INERTIA_PARAMS)
    v.reset(0, 0, 0)
    for _ in range(60):
        v.step([throttle, throttle], DT)
    return v


def steps_until(v: Vehicle, action, goal: float) -> int:
    for n in range(1, 101):
        v.step(action, DT)
        if v.speed == pytest.approx(goal, abs=1e-6):
            return n
    raise AssertionError("目標の速さに、届かない")


def test_inertia_limits_speed_change_per_step():
    """目標の速さを一気に変えても、1フレームで変わる速さは、上限以内（#630）。"""
    v = inertia_vehicle()
    limit = max(INERTIA_PARAMS.max_accel, INERTIA_PARAMS.max_decel) * DT
    rng = np.random.default_rng(0)
    for action in rng.choice([-1.0, -0.3, 0.0, 0.5, 1.0], size=(500, 2)):
        before = v.speed
        v.step(action, DT)
        assert abs(v.speed - before) <= limit + 1e-9


def test_inertia_start_is_not_instant():
    """止まっているところからの発進は、すぐには最高速にならない。約1秒で最高速（#630）。"""
    v = inertia_vehicle()
    v.step([1, 1], DT)
    assert v.speed == pytest.approx(INERTIA_PARAMS.max_accel * DT)
    assert 1 + steps_until(v, [1, 1], v.params.max_speed) == round(INERTIA_ACCEL_SECONDS / DT)


def test_inertia_brake_is_stronger_than_accel():
    """減速の方が、加速より強い。最高速から約0.7秒で止まる（#630）。"""
    assert INERTIA_PARAMS.max_decel > INERTIA_PARAMS.max_accel > 0
    assert steps_until(inertia_vehicle(1.0), [0, 0], 0.0) == round(INERTIA_BRAKE_SECONDS / DT)


def test_inertia_reversing_brakes_first_then_accelerates():
    """前進から後退へは、ブレーキの強さで止まってから、加速の強さで下がる。"""
    v = inertia_vehicle(1.0)
    top = v.params.max_speed
    for _ in range(round(INERTIA_BRAKE_SECONDS / DT)):
        v.step([-1, -1], DT)
    assert v.speed == pytest.approx(0.0, abs=1e-6)
    v.step([-1, -1], DT)
    assert v.speed == pytest.approx(-INERTIA_PARAMS.max_accel * DT)
    assert abs(v.speed) < top


def test_inertia_keeps_pivot_from_rest():
    """止まった状態からのその場の旋回は、慣性が無い車両と、まったく同じ（#630）。"""
    plain, heavy = Vehicle(), Vehicle(INERTIA_PARAMS)
    for v in (plain, heavy):
        v.reset(5, 5, 0)
        for _ in range(10):
            v.step([-0.4, 0.4], DT)
    assert (heavy.x, heavy.y, heavy.theta) == (plain.x, plain.y, plain.theta)


def test_inertia_pivot_command_while_moving_keeps_rolling():
    """走行中にその場の旋回を指令すると、指令どおりに向きを変えつつ、前進速度は徐々に落ちる。"""
    v = inertia_vehicle(1.0)
    v.step([-0.1, 0.1], DT)
    assert v.speed == pytest.approx(v.params.max_speed - INERTIA_PARAMS.max_decel * DT)
    assert v.v_r - v.v_l == pytest.approx(0.2 * v.params.max_speed)


def test_inertia_is_disabled_for_measured_versions():
    """測定済みの版（v1〜v9・k1・k2）の車両は、慣性が無効で、指令した速さにその瞬間になる（#630）。"""
    for version in (*benchmark.VERSIONS, "k1", "k2"):
        p = benchmark.vehicle_params_for(version)
        assert (p.max_accel, p.max_decel) == (0.0, 0.0), version
    v = Vehicle()
    v.reset(0, 0, 0)
    for throttle in (1.0, -1.0, 0.3, 0.0):
        v.step([throttle, throttle], DT)
        assert v.speed == throttle * v.params.max_speed
