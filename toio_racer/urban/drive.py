"""信号機が1つの一本道を、交通ルールを守って走る（#172 第1弾）。

道は、まっすぐな1本。座標は、道に沿った座標（始点が x=0・中心線が y=0）。
基準の制御は、Pure Pursuit（コースの中心線を追う）に、「赤と黄では、停止線の手前で止まる」処理を足したもの。
学習は使わない。結果は、再生用のデータ（``app/results/urban_u1.json``）に書き出し、画面で再生する。

評価は、目的地までのタイム。赤信号で待つと、その分が、タイムの損になる（信号なしの走りと比べた、遅れ）。
停止線を、赤のときに越えたら、違反として数える。
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

from ..controller.pure_pursuit import PurePursuit
from ..mat import CUBE_BODY_MM, mm_to_units
from ..simulator.track import Track
from ..simulator.vehicle import Vehicle, VehicleParams
from .signal import GREEN, RED, YELLOW, TrafficSignal

VERSION = "u1"
PATH = Path(__file__).resolve().parents[2] / "app" / "results" / f"urban_{VERSION}.json"

PHYSICS_DT = 0.02  # 物理の刻み [s]
RECORD_EVERY = 2  # 何ステップごとに、再生用に記録するか（再生の刻みは PHYSICS_DT × RECORD_EVERY = 0.04秒）
TIME_LIMIT = 40.0  # これを過ぎても目的地に着かなければ、完走しなかったことにする [s]
BRAKE_ZONE = 40.0  # 停止線のこの距離手前から、なめらかに減速する [unit]
STOP_MARGIN = 5.0  # 停止線の、この距離手前に止まる [unit]
IDLE_SPEED = 1.0  # これより遅ければ、止まって待っているとみなす [unit/s]


@dataclass(frozen=True)
class Scenario:
    """一本道と、信号機1つ。長さは、A3の長い辺（420mm）に収まる。"""

    length: float = 290.0  # 道の長さ [unit]
    width: float = 36.0  # 道幅 [unit]。toioの車体（約23）より広い
    stop_line: float = 160.0  # 停止線の位置（始点から）。車の前端が、これを越えると、信号を通過
    goal: float = 270.0  # 目的地の位置。車の中心が、これを越えたら、到着
    start_x: float = 20.0  # 車の中心の、はじめの位置
    speed_ratio: float = 0.3  # 巡航の速さ（最高速度に対する割合）
    signal: TrafficSignal = field(default_factory=lambda: TrafficSignal(green=4.0, yellow=1.0, red=4.0, offset=5.0))


DEFAULT_SCENARIO = Scenario()  # 時刻0は、赤のはじまり（約4秒）。車は約2秒で停止線に着くので、はじめの赤で、待つ


def _body() -> float:
    return mm_to_units(CUBE_BODY_MM)


def drive(scenario: Scenario = DEFAULT_SCENARIO, seed: int = 0, *, with_signal: bool = True, obey: bool = True) -> dict:
    """1回、走らせる。同じ ``seed`` なら、同じ結果になる（はじめの位置・向きの、わずかなずれだけが、種で変わる）。

    ``with_signal=False`` は、信号機が無い道（いつも青）。タイムの比べる相手。
    ``obey=False`` は、信号を無視して走る（違反の数え方を、確かめるためだけに使う）。
    """
    rng = np.random.default_rng(seed)
    body = _body()
    track = Track([(0.0, 0.0), (scenario.length / 2.0, 0.0), (scenario.length, 0.0)], scenario.width, closed=False, spacing=5.0)
    params = VehicleParams()
    vehicle = Vehicle(params)
    vehicle.reset(scenario.start_x, float(rng.uniform(-3.0, 3.0)), float(rng.uniform(-0.05, 0.05)))
    pp = PurePursuit(track, params, speed_ratio=scenario.speed_ratio)
    signal = scenario.signal

    frames: list[list[float]] = []
    lights: list[str] = []
    t, step, violations, off_road, wait = 0.0, 0, 0, 0, 0.0
    arrived = False
    was_off = False
    front = vehicle.x + body / 2.0
    while t <= TIME_LIMIT:
        state = signal.state_at(t) if with_signal else GREEN
        if step % RECORD_EVERY == 0:
            frames.append([round(vehicle.x, 2), round(vehicle.y, 2), round(vehicle.theta, 3)])
            lights.append(state)
        action = pp.action(vehicle.x, vehicle.y, vehicle.theta, vehicle.speed)
        gap = scenario.stop_line - front  # 停止線までの距離（前端から）。越えていれば、負
        if obey and state != GREEN and gap > 0:  # 赤と黄は、停止線の手前で止まる（もう越えた車は、そのまま通り抜ける）
            action = action * float(np.clip((gap - STOP_MARGIN) / BRAKE_ZONE, 0.0, 1.0))
        vehicle.step(action, PHYSICS_DT)
        t = round(t + PHYSICS_DT, 6)
        step += 1
        new_front = vehicle.x + body / 2.0
        if with_signal and front <= scenario.stop_line < new_front and state == RED:
            violations += 1  # 赤のとき、停止線を越えた
        front = new_front
        if abs(vehicle.speed) < IDLE_SPEED:
            wait += PHYSICS_DT
        out = abs(vehicle.y) > scenario.width / 2.0
        if out and not was_off:
            off_road += 1
        was_off = out
        if vehicle.x >= scenario.goal:
            arrived = True
            break
    frames.append([round(vehicle.x, 2), round(vehicle.y, 2), round(vehicle.theta, 3)])
    lights.append(signal.state_at(t) if with_signal else GREEN)
    return {
        "completed": arrived and violations == 0 and off_road == 0,
        "arrived": arrived,
        "time": round(t, 2) if arrived else None,
        "wait": round(wait, 2),
        "violations": violations,
        "off_road": off_road,
        "dt": PHYSICS_DT * RECORD_EVERY,
        "frames": frames,
        "signal": "".join(lights),
    }


def build(scenario: Scenario = DEFAULT_SCENARIO, seed: int = 0) -> dict:
    """画面の再生用のデータ。信号機のある走りと、信号機が無い走り（タイムの比べる相手）を、並べて持つ。"""
    run = drive(scenario, seed)
    free = drive(scenario, seed, with_signal=False)
    return {
        "version": VERSION,
        "seed": seed,
        "road": {**{k: v for k, v in asdict(scenario).items() if k != "signal"}, "body": round(_body(), 3), "signal": asdict(scenario.signal)},
        "summary": {
            "time": run["time"],
            "free_time": free["time"],
            "wait": run["wait"],
            "delay": None if run["time"] is None or free["time"] is None else round(run["time"] - free["time"], 2),
            "violations": run["violations"],
            "off_road": run["off_road"],
            "completed": run["completed"],
        },
        "run": run,
    }

