"""公道モード（#172 第1弾: 信号機1つの一本道）。"""

import json

import numpy as np
import pytest

from toio_racer.urban import DEFAULT_SCENARIO, TrafficSignal, build, drive
from toio_racer.urban.drive import PATH, _body

SIGNAL = TrafficSignal(green=4.0, yellow=1.0, red=4.0, offset=0.0)


def test_signal_shows_green_then_yellow_then_red_at_fixed_times():
    assert [SIGNAL.state_at(t) for t in (0.0, 3.99, 4.0, 4.99, 5.0, 8.99)] == ["G", "G", "Y", "Y", "R", "R"]


def test_signal_repeats_every_cycle():
    assert SIGNAL.cycle == 9.0
    assert all(SIGNAL.state_at(t) == SIGNAL.state_at(t + 9.0 * k) for t in (0.0, 4.5, 6.0, 8.5) for k in (1, 3))


def test_signal_offset_shifts_the_start_of_the_cycle():
    shifted = TrafficSignal(green=4.0, yellow=1.0, red=4.0, offset=5.0)
    assert shifted.state_at(0.0) == "R"  # 時刻0は、赤のはじまり
    assert shifted.state_at(4.0) == "G"


def test_signal_rejects_non_positive_durations():
    with pytest.raises(ValueError):
        TrafficSignal(green=0.0)


@pytest.mark.parametrize("seed", range(6))
def test_car_never_crosses_the_stop_line_while_red(seed):
    run = drive(DEFAULT_SCENARIO, seed)
    half = _body() / 2.0
    line = DEFAULT_SCENARIO.stop_line
    assert run["violations"] == 0
    for (x, _y, _t), light in zip(run["frames"], run["signal"]):
        if light in ("R", "Y"):
            assert x + half <= line  # 赤と黄の間は、車の前端が、停止線の手前にある（越えかけの車は、いない）


def test_car_waits_for_red_then_goes_and_arrives_later_than_without_a_signal():
    run, free = drive(DEFAULT_SCENARIO, 0), drive(DEFAULT_SCENARIO, 0, with_signal=False)
    assert run["completed"] and free["completed"]
    assert run["wait"] > 0.0 and free["wait"] == 0.0  # 赤で止まって待つ。信号が無い道では、待たない
    assert run["time"] > free["time"]  # 赤で待った分、タイムが長い


def test_ignoring_the_signal_counts_a_violation():
    run = drive(DEFAULT_SCENARIO, 0, obey=False)
    assert run["violations"] == 1
    assert not run["completed"]  # 着いても、違反があれば、完走とは認めない
    assert run["arrived"]


def test_a_road_without_a_signal_has_no_violations():
    assert drive(DEFAULT_SCENARIO, 3, with_signal=False)["violations"] == 0


def test_same_seed_gives_the_same_run_and_other_seeds_differ_slightly():
    a, b, c = drive(DEFAULT_SCENARIO, 1), drive(DEFAULT_SCENARIO, 1), drive(DEFAULT_SCENARIO, 2)
    assert a == b
    assert a["frames"] != c["frames"]
    assert abs(a["time"] - c["time"]) < 0.5  # 種で変わるのは、はじめの位置・向きのわずかなずれだけ


def test_car_stays_on_the_road():
    assert all(drive(DEFAULT_SCENARIO, s)["off_road"] == 0 for s in range(4))


def test_replay_data_has_a_light_for_every_frame():
    d = build()
    assert len(d["run"]["signal"]) == len(d["run"]["frames"])
    assert set(d["run"]["signal"]) <= {"G", "Y", "R"}
    assert d["summary"]["delay"] == pytest.approx(d["summary"]["time"] - d["summary"]["free_time"], abs=0.01)
    assert d["road"]["signal"] == {"green": 4.0, "yellow": 1.0, "red": 4.0, "offset": 5.0}


def test_checked_in_replay_data_matches_the_build():
    assert json.loads(PATH.read_text(encoding="utf-8")) == json.loads(json.dumps(build()))  # 書き出し直さないと、ずれる
