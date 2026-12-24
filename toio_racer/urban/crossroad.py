"""十字路1つと、目的地への最短ルートを走る（#172 第2弾）。

西の端（W）からスタートし、交差点（C）を通って、東（E・直進）・北（N・左）・南（S・右）のどれかへ着く。
東西の信号と、南北の信号は、周期を半分ずらす（東西が青のとき、南北は赤）。
座標は、数学の向き（x が東、y が北）。基準の制御は、第1弾と同じ（Pure Pursuit＋赤と黄で止まる）。曲がるときは、曲がり角を、円弧でなめらかにつなぐ。
結果は、再生用のデータ（``app/results/urban_x1.json``）に書き出す。
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

from ..controller.pure_pursuit import PurePursuit
from ..simulator.track import Track
from ..simulator.vehicle import Vehicle, VehicleParams
from .drive import BRAKE_ZONE, IDLE_SPEED, PHYSICS_DT, RECORD_EVERY, STOP_MARGIN, TIME_LIMIT, _body
from .network import RoadNetwork
from .signal import GREEN, RED, TrafficSignal

VERSION = "x1"
PATH = Path(__file__).resolve().parents[2] / "app" / "results" / f"urban_{VERSION}.json"
GOALS = {"E": "直進（東）", "N": "左（北）", "S": "右（南）"}
ARC_POINTS = 12  # 曲がり角の円弧の、点の数


@dataclass(frozen=True)
class CrossScenario:
    arm: float = 150.0  # 交差点の中心から、各端までの距離 [unit]
    width: float = 36.0
    stop_line: float = -28.0  # 西からの進入側の、停止線の位置（x）。交差点の手前
    corner: float = 18.0  # 曲がり角の、円弧の大きさ（交差点の端から曲がりはじめる）
    start_x: float = -130.0
    speed_ratio: float = 0.3
    ew: TrafficSignal = field(default_factory=lambda: TrafficSignal(green=4.0, yellow=1.0, red=5.0, offset=5.0))

    @property
    def ns(self) -> TrafficSignal:
        """南北の信号。東西が青と黄の間（5秒）、赤になるよう、周期の5秒目から始める。"""
        e = self.ew
        return TrafficSignal(green=e.green, yellow=e.yellow, red=e.red, offset=e.offset + e.green + e.yellow)


CROSS = CrossScenario()


def network(s: CrossScenario = CROSS) -> RoadNetwork:
    net = RoadNetwork()
    for name, (x, y) in {"C": (0, 0), "W": (-s.arm, 0), "E": (s.arm, 0), "N": (0, s.arm), "S": (0, -s.arm)}.items():
        net.add_node(name, x, y)
    for end in "WENS":
        net.add_road("C", end)
    return net


def _centerline(net: RoadNetwork, route: list[str], corner: float) -> list[tuple[float, float]]:
    """ルート（節の並び）を、曲がり角を円弧にした、点の列にする。"""
    pts = [net.nodes[route[0]]]
    for a, b, c in zip(route, route[1:], route[2:]):
        pa, pb, pc = (np.array(net.nodes[n]) for n in (a, b, c))
        d1, d2 = (pb - pa) / np.linalg.norm(pb - pa), (pc - pb) / np.linalg.norm(pc - pb)
        p0, p2 = pb - d1 * corner, pb + d2 * corner
        for t in np.linspace(0.0, 1.0, ARC_POINTS):  # 2次ベジェ曲線（制御点は曲がり角）
            pts.append(tuple(((1 - t) ** 2) * p0 + 2 * (1 - t) * t * pb + (t**2) * p2))
    pts.append(net.nodes[route[-1]])
    return pts


def drive(goal: str, scenario: CrossScenario = CROSS, seed: int = 0, *, obey: bool = True) -> dict:
    """西から、目的地 ``goal``（"E"・"N"・"S"）まで、1回走らせる。同じ種なら、同じ結果になる。"""
    rng = np.random.default_rng(seed)
    net = network(scenario)
    route, route_len = net.shortest_route("W", goal)
    track = Track(_centerline(net, route, scenario.corner), scenario.width, closed=False, spacing=5.0)
    params = VehicleParams()
    vehicle = Vehicle(params)
    vehicle.reset(scenario.start_x, float(rng.uniform(-3.0, 3.0)), float(rng.uniform(-0.05, 0.05)))
    pp = PurePursuit(track, params, speed_ratio=scenario.speed_ratio)
    body = _body()
    ew, ns = scenario.ew, scenario.ns
    gx, gy = net.nodes[goal]

    frames: list[list[float]] = []
    lights: list[str] = []  # 東西の信号の色（南北は、西からの車が見ないので、画面は ``ns_signal`` から求める）
    ns_lights: list[str] = []
    t, step, violations, off_road, wait = 0.0, 0, 0, 0, 0.0
    arrived, was_off = False, False
    front = vehicle.x + body / 2.0
    hint = None

    def record(state: str) -> None:
        frames.append([round(vehicle.x, 2), round(vehicle.y, 2), round(vehicle.theta, 3)])
        lights.append(state)
        ns_lights.append(ns.state_at(t))

    while t <= TIME_LIMIT:
        state = ew.state_at(t)
        if step % RECORD_EVERY == 0:
            record(state)
        action = pp.action(vehicle.x, vehicle.y, vehicle.theta, vehicle.speed)
        gap = scenario.stop_line - (vehicle.x + body / 2.0)
        if obey and state != GREEN and gap > 0:
            action = action * float(np.clip((gap - STOP_MARGIN) / BRAKE_ZONE, 0.0, 1.0))
        vehicle.step(action, PHYSICS_DT)
        t = round(t + PHYSICS_DT, 6)
        step += 1
        new_front = vehicle.x + body / 2.0
        if front <= scenario.stop_line < new_front and state == RED:
            violations += 1
        front = new_front
        if abs(vehicle.speed) < IDLE_SPEED:
            wait += PHYSICS_DT
        _, lat, _, hint = track.project((vehicle.x, vehicle.y), hint)
        out = abs(lat) > scenario.width / 2.0
        if out and not was_off:
            off_road += 1
        was_off = out
        if math.hypot(vehicle.x - gx, vehicle.y - gy) < 12.0 or (goal == "E" and vehicle.x >= gx - 10.0):
            arrived = True
            break
    record(ew.state_at(t))
    return {
        "goal": goal,
        "route": route,
        "route_length": round(route_len, 1),
        "completed": arrived and violations == 0 and off_road == 0,
        "arrived": arrived,
        "time": round(t, 2) if arrived else None,
        "wait": round(wait, 2),
        "violations": violations,
        "off_road": off_road,
        "dt": PHYSICS_DT * RECORD_EVERY,
        "frames": frames,
        "signal": "".join(lights),
        "ns_signal": "".join(ns_lights),
        "centerline": np.round(track.points, 1).tolist(),
    }


def build(scenario: CrossScenario = CROSS, seed: int = 0) -> dict:
    """画面の再生用のデータ。目的地ごとの走りを、並べて持つ。"""
    runs = {g: drive(g, scenario, seed) for g in GOALS}
    return {
        "version": VERSION,
        "seed": seed,
        "road": {
            "arm": scenario.arm, "width": scenario.width, "stop_line": scenario.stop_line, "body": round(_body(), 3),
            "ew": asdict(scenario.ew), "ns": asdict(scenario.ns),
        },
        "goals": GOALS,
        "runs": runs,
    }
