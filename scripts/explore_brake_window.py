"""先のカーブの手前から減速する効果（``brake_window``）が、どんな形のコースで出るかを調べる（#278）。開発用。CIでは動かさない。

学習は使わない。直線の長さと、カーブの急さを変えたコースで、規則の制御（先読みを動的に変えるPure Pursuit）だけを走らせて比べる。

- コースの形（道幅は固定）:
  - ``stadium``: 2本の直線を、半円でつないだ長円。直線の長さ ``L`` と、カーブの半径 ``R`` を変える
  - ``rect``: 角を丸めた長方形（90度のカーブが4つ）。長い辺 ``L`` と、カーブの半径 ``R`` を変える
- 制御: 曲がりでの減速の強さ（``curve_slowdown``）と、先のカーブの手前からの減速の距離（``brake_window``）を、格子状に振る
- 車の加減速の遅れ（``--motor-lag``。秒）: 0（既定。v7の車。速度の変化が、即座に反映される）では、早めに減速しても、物理的な得は無い。遅れを足すと、早めの減速が効くかを、調べられる
- 比べ方: ``brake_window = 0``（今のカーブでしか減速しない）と、``brake_window > 0`` で、コースアウト0回で完走できる最短の周回時間を比べる

実行例（4コアで、数分）::

    python scripts/explore_brake_window.py --out brake_window.json
"""

from __future__ import annotations

import argparse
import json
import dataclasses
from itertools import product
from multiprocessing import Pool

import numpy as np

from toio_racer import benchmark, mat
from toio_racer.controller.pure_pursuit import AdaptivePurePursuit, rule_kwargs
from toio_racer.learning.replay import run_lap
from toio_racer.simulator.track import Track

WIDTH = 26.0
CURVE_SLOWDOWN = (2.0, 5.0, 10.0, 15.0, 25.0, 40.0)
BRAKE_WINDOW = (0.0, 10.0, 20.0, 40.0, 60.0)
STRAIGHTS = (40.0, 80.0, 140.0, 200.0)  # 直線の長さ
RADII = (13.0, 20.0, 26.0, 39.0)  # カーブの半径（道幅の 0.5・0.77・1・1.5 倍）


def _arc(cx: float, cy: float, r: float, a0: float, a1: float, n: int = 40) -> np.ndarray:
    t = np.linspace(a0, a1, n, endpoint=False)
    return np.c_[cx + r * np.cos(t), cy + r * np.sin(t)]


def _line(p: np.ndarray, q: np.ndarray, step: float = 2.0) -> np.ndarray:
    n = max(int(np.hypot(*(q - p)) / step), 1)
    return np.c_[np.linspace(p[0], q[0], n, endpoint=False), np.linspace(p[1], q[1], n, endpoint=False)]


def stadium(length: float, radius: float) -> np.ndarray:
    """直線 ``length`` と、半径 ``radius`` の半円2つでできた、長円の中心線。"""
    h = length / 2.0
    return np.vstack([
        _line(np.array([-h, radius]), np.array([h, radius])),
        _arc(h, 0.0, radius, np.pi / 2, -np.pi / 2),
        _line(np.array([h, -radius]), np.array([-h, -radius])),
        _arc(-h, 0.0, radius, -np.pi / 2, -3 * np.pi / 2),
    ])


def rect(length: float, radius: float) -> np.ndarray:
    """長い辺 ``length``・短い辺 ``length / 2`` で、角を半径 ``radius`` に丸めた長方形の中心線（時計回り）。"""
    w, h = length / 2.0, length / 4.0  # 中心から、辺までの距離
    r = min(radius, h)
    parts = []
    corners = [(-w + r, h - r, np.pi, np.pi / 2), (w - r, h - r, np.pi / 2, 0.0), (w - r, -h + r, 0.0, -np.pi / 2), (-w + r, -h + r, -np.pi / 2, -np.pi)]
    # 上辺（左→右）、右上の角、右辺（上→下）、右下の角、下辺（右→左）、左下の角、左辺（下→上）、左上の角
    parts += [_line(np.array([-w + r, h]), np.array([w - r, h])), _arc(*corners[1][:2], r, corners[1][2], corners[1][3])]
    parts += [_line(np.array([w, h - r]), np.array([w, -h + r])), _arc(*corners[2][:2], r, corners[2][2], corners[2][3])]
    parts += [_line(np.array([w - r, -h]), np.array([-w + r, -h])), _arc(*corners[3][:2], r, corners[3][2], corners[3][3])]
    parts += [_line(np.array([-w, -h + r]), np.array([-w, h - r])), _arc(*corners[0][:2], r, corners[0][2], corners[0][3])]
    return np.vstack(parts)


SHAPES = {"stadium": stadium, "rect": rect}


def build_track(shape: str, length: float, radius: float) -> Track:
    pts = SHAPES[shape](length, radius) + np.array(mat.MAT_CENTER)
    return Track(pts, WIDTH, closed=True, spacing=5.0, track_id=f"{shape}-{int(length)}-{int(radius)}", name=f"{shape} L={length:g} R={radius:g}")


def run_one(args: tuple) -> dict:
    shape, length, radius, slowdown, window, motor_lag = args
    track = build_track(shape, length, radius)
    params = dataclasses.replace(benchmark.vehicle_params_for("v7"), motor_lag=motor_lag)

    def factory(env):
        pp = AdaptivePurePursuit(env.track, env.vehicle.params, **{**rule_kwargs(env.track.width), "curve_slowdown": slowdown, "brake_window": window})

        def act(_obs):
            v = env.vehicle
            return pp.action(v.x, v.y, v.theta, v.speed)

        return act

    lap = run_lap(factory, track, vehicle_params=params)
    return {"shape": shape, "length": length, "radius": radius, "slowdown": slowdown, "window": window,
            "completed": lap["completed"], "time": lap["lap_time"], "respawns": lap["respawns"], "motor_lag": motor_lag}


def summarize(rows: list[dict]) -> list[dict]:
    """形ごとに、``brake_window`` が0のときと、0より大きいときの、コースアウト0で完走できる最短の周回時間を比べる。"""
    out = []
    for key in sorted({(r["shape"], r["length"], r["radius"]) for r in rows}):
        mine = [r for r in rows if (r["shape"], r["length"], r["radius"]) == key]

        def best(pick):
            ok = [r for r in mine if pick(r) and r["completed"] and r["respawns"] == 0]
            return min(ok, key=lambda r: r["time"]) if ok else None

        b0, b1 = best(lambda r: r["window"] == 0.0), best(lambda r: r["window"] > 0.0)
        gain = None if not (b0 and b1) else round((b0["time"] - b1["time"]) / b0["time"] * 100, 1)
        out.append({"shape": key[0], "length": key[1], "radius": key[2],
                    "without": b0 and {"time": b0["time"], "slowdown": b0["slowdown"]},
                    "with": b1 and {"time": b1["time"], "slowdown": b1["slowdown"], "window": b1["window"]},
                    "gain_percent": gain, "only_with": bool(b1 and not b0), "only_without": bool(b0 and not b1)})
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default="brake_window.json")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--motor-lag", type=float, default=0.0, help="車の加減速の遅れ（秒）。0.0はv7の車")
    args = ap.parse_args()
    jobs = [(s, L, R, cs, bw, args.motor_lag) for s, L, R in product(SHAPES, STRAIGHTS, RADII) for cs, bw in product(CURVE_SLOWDOWN, BRAKE_WINDOW)]
    with Pool(args.workers) as pool:
        rows = pool.map(run_one, jobs, chunksize=4)
    summary = summarize(rows)
    json.dump({"width": WIDTH, "motor_lag": args.motor_lag, "rows": rows, "summary": summary}, open(args.out, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"{'形':8s} {'直線':>5s} {'半径':>5s} | {'window=0':>16s} | {'window>0':>26s} | 短縮")
    for s in summary:
        w0 = f"{s['without']['time']:.2f}s(cs{s['without']['slowdown']:g})" if s["without"] else "完走なし"
        w1 = f"{s['with']['time']:.2f}s(cs{s['with']['slowdown']:g},bw{s['with']['window']:g})" if s["with"] else "完走なし"
        print(f"{s['shape']:8s} {s['length']:5g} {s['radius']:5g} | {w0:>16s} | {w1:>26s} | {s['gain_percent'] if s['gain_percent'] is not None else '-'}%")


if __name__ == "__main__":
    main()
