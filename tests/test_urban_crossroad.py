"""公道モード（#172 第2弾: 十字路1つと、左右の進路選択）。"""

import json

import pytest

from toio_racer.urban import crossroad
from toio_racer.urban.crossroad import CROSS, GOALS, build, drive, network
from toio_racer.urban.drive import _body
from toio_racer.urban.network import RoadNetwork


def test_ns_signal_is_red_while_ew_is_green_or_yellow():
    ew, ns = CROSS.ew, CROSS.ns
    for k in range(int(ew.cycle * 20)):
        t = k * 0.05
        if ew.state_at(t) in ("G", "Y"):
            assert ns.state_at(t) == "R"
        if ns.state_at(t) in ("G", "Y"):
            assert ew.state_at(t) == "R"


def test_ns_turns_green_when_ew_turns_red():
    ew, ns = CROSS.ew, CROSS.ns
    assert (ew.state_at(0.0), ns.state_at(0.0)) == ("R", "G")
    assert (ew.state_at(5.0), ns.state_at(5.0)) == ("G", "R")


@pytest.mark.parametrize("goal", list(GOALS))
def test_car_reaches_every_goal_without_violations(goal):
    run = drive(goal)
    assert run["completed"], run["violations"]
    assert run["route"] == ["W", "C", goal]
    assert run["wait"] > 0.0  # はじめの赤で、待つ


@pytest.mark.parametrize("goal", list(GOALS))
@pytest.mark.parametrize("seed", range(3))
def test_car_never_crosses_the_stop_line_while_red(goal, seed):
    run = drive(goal, seed=seed)
    half = _body() / 2.0
    assert run["violations"] == 0
    for (x, _y, _t), light in zip(run["frames"], run["signal"]):
        if light in ("R", "Y"):
            assert x + half <= CROSS.stop_line


def test_ignoring_the_signal_counts_a_violation():
    run = drive("N", obey=False)
    assert run["violations"] == 1 and not run["completed"]


def test_turning_destinations_end_on_the_matching_side():
    assert drive("N")["frames"][-1][1] > 100  # 左（北）: y が正
    assert drive("S")["frames"][-1][1] < -100  # 右（南）: y が負
    assert drive("E")["frames"][-1][0] > 100


def test_shortest_route_avoids_a_longer_detour():
    net = network()
    net.add_node("D", 0.0, 400.0)  # 遠回りの節
    net.add_road("W", "D")
    net.add_road("D", "E")
    route, dist = net.shortest_route("W", "E")
    assert route == ["W", "C", "E"] and dist == pytest.approx(300.0)


def test_unreachable_or_unknown_nodes_raise():
    net = RoadNetwork()
    net.add_node("A", 0, 0)
    net.add_node("B", 1, 0)
    with pytest.raises(ValueError):
        net.shortest_route("A", "B")
    with pytest.raises(ValueError):
        net.shortest_route("A", "Z")


def test_same_seed_gives_the_same_run():
    assert drive("S", seed=2) == drive("S", seed=2)
    assert drive("S", seed=2)["frames"] != drive("S", seed=3)["frames"]


def test_replay_data_has_every_goal_and_matching_lengths():
    d = build()
    assert set(d["runs"]) == set(GOALS)
    for run in d["runs"].values():
        assert len(run["signal"]) == len(run["ns_signal"]) == len(run["frames"])


def test_checked_in_replay_data_matches_the_build():
    assert json.loads(crossroad.PATH.read_text(encoding="utf-8")) == json.loads(json.dumps(build()))
