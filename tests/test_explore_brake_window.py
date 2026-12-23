"""先読み減速の調査スクリプト（scripts/explore_brake_window.py。#278）の、最低限の確認。"""

import importlib.util
from pathlib import Path

import numpy as np
import pytest

_SPEC = importlib.util.spec_from_file_location("explore_brake_window", Path(__file__).resolve().parents[1] / "scripts" / "explore_brake_window.py")
E = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(E)


@pytest.mark.parametrize("shape", list(E.SHAPES))
@pytest.mark.parametrize("length,radius", [(40.0, 13.0), (140.0, 26.0), (200.0, 39.0)])
def test_shapes_are_closed_loops_without_jumps(shape, length, radius):
    pts = E.SHAPES[shape](length, radius)
    ring = np.vstack([pts, pts[0]])
    assert np.linalg.norm(np.diff(ring, axis=0), axis=1).max() <= 3.5  # 点の間隔が飛ばない（閉じている）


def test_rect_corner_radius_is_capped_by_the_short_side():
    # 長方形の短い辺は、長い辺の半分。角の半径は、直線の長さの4分の1までに切られる（docsの注）
    narrow = E.rect(40.0, 39.0)
    assert np.ptp(narrow[:, 1]) == pytest.approx(20.0, abs=0.5)


def test_one_lap_runs_and_without_lag_early_braking_does_not_help():
    base = E.run_one(("rect", 80.0, 13.0, 15.0, 0.0, 0.0))
    early = E.run_one(("rect", 80.0, 13.0, 15.0, 40.0, 0.0))
    assert base["completed"] and early["completed"]
    assert early["time"] >= base["time"]  # 遅れが0の車では、早めの減速は、得にならない（docs/brake-window-exploration.md）
