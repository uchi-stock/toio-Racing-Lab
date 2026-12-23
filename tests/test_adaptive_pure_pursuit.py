"""先読みを動的に変えるPure Pursuit（#171 Phase 1）。学習は使わない。"""

import json

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.controller.pure_pursuit import AdaptivePurePursuit, PurePursuit
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.learning.evaluate import adaptive_pure_pursuit_factory, pure_pursuit_factory
from toio_racer.learning.replay import run_lap
from toio_racer.learning.results import main_run_ids, save_run
from toio_racer.simulator.track import Track


def circle(radius=100.0, n=120, width=30.0) -> Track:
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    return Track(np.c_[radius * np.cos(a), radius * np.sin(a)], width, closed=True)


def oval_course() -> dict:
    return next(c for c in benchmark.load() if c["id"] == "oval")


# --- 前方の曲がり ---

def test_bend_ahead_is_zero_on_a_straight_and_distance_over_radius_on_an_arc():
    t = Track([[0, 0], [100, 0], [200, 0], [300, 0]], 30.0, closed=False)
    assert t.bend_ahead(0.0, 100.0) == pytest.approx(0.0, abs=1e-9)
    c = circle(radius=100.0)
    assert c.bend_ahead(10.0, 60.0) == pytest.approx(60.0 / 100.0, rel=0.1)
    assert c.bend_ahead(10.0, 0.0) == 0.0


def test_bend_ahead_wraps_around_the_lap_boundary():
    c = circle(radius=100.0)
    assert c.bend_ahead(c.length - 10.0, 60.0) == pytest.approx(0.6, rel=0.1)


# --- 先読み距離の規則 ---

def make(**kw) -> AdaptivePurePursuit:
    return AdaptivePurePursuit(circle(), **kw)


def test_lookahead_is_longer_when_fast_and_on_straights_and_shorter_in_bends():
    pp = make(lookahead_min=30.0, lookahead_max=60.0, curve_gain=2.0)
    vmax = pp.params.max_speed
    assert pp.lookahead_for(vmax, 0.0) == pytest.approx(60.0)  # 速くて、先が真っすぐ: 上限
    assert pp.lookahead_for(0.0, 0.0) == pytest.approx(30.0)  # 止まっている: 下限
    assert pp.lookahead_for(vmax, 0.0) > pp.lookahead_for(vmax, 1.0) > pp.lookahead_for(vmax, 3.0)  # 先がカーブなら、近くを見る
    assert pp.lookahead_for(vmax, 1.0) > pp.lookahead_for(vmax * 0.3, 1.0)


@pytest.mark.parametrize("speed", [-1e9, -50.0, 0.0, 1e9])
@pytest.mark.parametrize("bend", [-5.0, 0.0, 1e9])
def test_lookahead_never_leaves_its_bounds_even_for_abnormal_inputs(speed, bend):
    pp = make(lookahead_min=12.0, lookahead_max=40.0)
    assert 12.0 <= pp.lookahead_for(speed, bend) <= 40.0


def test_upper_bound_below_lower_bound_is_rejected():
    with pytest.raises(ValueError):
        make(lookahead_min=30.0, lookahead_max=10.0)


def test_parameters_can_be_given_from_outside():
    pp = make(lookahead_min=8.0, lookahead_max=25.0, curve_gain=0.5, bend_window=20.0, steering_gain=1.5, speed_ratio=0.5)
    assert (pp.lookahead_min, pp.lookahead_max, pp.curve_gain, pp.bend_window, pp.steering_gain, pp.speed_ratio) == (
        8.0, 25.0, 0.5, 20.0, 1.5, 0.5)


def test_steering_gain_scales_the_curvature_only():
    t = circle()
    x, y, th = 100.0, -5.0, np.pi / 2 + 0.2  # 中心線から少しずれて、向きも少しずれている
    base = AdaptivePurePursuit(t, steering_gain=1.0).plan(x, y, th, 80.0)
    gained = AdaptivePurePursuit(t, steering_gain=2.0).plan(x, y, th, 80.0)
    assert gained[1] == pytest.approx(base[1] * 2.0)
    assert gained[2] == pytest.approx(base[2])  # 目標点への角度は、同じ


# --- 走行ログ ---

def test_every_plan_is_logged_with_lookahead_curvature_and_speed_and_reset_clears_it():
    pp = AdaptivePurePursuit(circle())
    for sp in (0.0, 50.0, 120.0):
        pp.plan(100.0, 0.0, np.pi / 2, sp)
    assert len(pp.trace) == 3
    ld, curvature, speed = pp.trace[-1]
    assert pp.lookahead_min <= ld <= pp.lookahead_max and curvature == pytest.approx(0.01, rel=0.3) and speed == 120.0
    pp.reset()
    assert pp.trace == []


# --- 環境との結びつき ---

def test_factory_supports_continuous_only_and_the_fixed_version_is_untouched():
    with pytest.raises(ValueError):
        adaptive_pure_pursuit_factory(RacingEnv(tracks=[circle()], action_mode="discrete"))
    env = RacingEnv(tracks=[circle()], action_mode="continuous")
    env.reset(seed=0)  # 方策は、コースが決まった（reset）あとに作る（run_lap と同じ順）
    assert hasattr(adaptive_pure_pursuit_factory(env), "trace")
    assert not hasattr(pure_pursuit_factory(env), "trace")  # 固定版には、ログが無い（従来どおり）
    assert isinstance(PurePursuit(circle()), PurePursuit)


def test_run_lap_records_the_trace_only_for_the_adaptive_controller():
    c = oval_course()
    lap = run_lap(adaptive_pure_pursuit_factory, c["track"], "continuous", "none", "respawn", c.get("vehicle_params"))
    tr = lap["trace"]
    assert lap["completed"] and len(tr["lookahead"]) == len(tr["curvature"]) == len(tr["speed"]) > 10 and tr["dt"] > 0
    assert max(tr["lookahead"]) > min(tr["lookahead"])  # 先読み距離が、実際に動的に変わっている
    fixed = run_lap(pure_pursuit_factory, c["track"], "continuous", "none", "respawn", c.get("vehicle_params"))
    assert "trace" not in fixed


def test_adaptive_still_finishes_every_fixed_course_and_is_not_much_slower_than_the_fixed_version():
    """比べる基準（固定版）から、大きく悪くならないことの見張り。改善の大きさは、docs/adaptive-pure-pursuit.md に記録。"""
    fixed = benchmark.run_benchmark(pure_pursuit_factory)["summary"]
    adaptive = benchmark.run_benchmark(adaptive_pure_pursuit_factory)["summary"]
    assert adaptive["completed"] == adaptive["courses"] == 3
    assert adaptive["total_time"] <= fixed["total_time"] * 1.05
    assert adaptive == benchmark.run_benchmark(adaptive_pure_pursuit_factory)["summary"]  # 決定的（同じ条件なら、同じ結果）


# --- 結果の登録・メインの選び方 ---

def run(rid, kind, total, mode="continuous", completed=3):
    return {"id": rid, "kind": kind, "action_mode": mode, "created": rid, "summary": {"completed": completed, "total_time": total}}


def test_main_runs_keep_the_best_adaptive_run_and_its_baseline_as_a_third_kind():
    runs = [
        run("pp-d", "pure_pursuit", 18, "discrete"), run("pp-c", "pure_pursuit", 10),
        run("ppo-d", "ppo", 30, "discrete"), run("ad-1", "adaptive_pure_pursuit", 11), run("ad-2", "adaptive_pure_pursuit", 10.5),
    ]
    assert main_run_ids(runs) == {"ppo-d", "pp-d", "ad-2", "pp-c"}  # PPO＋同じ方式の基準、先読み調整＋同じ方式の基準


def test_main_runs_with_only_adaptive_runs_and_without_any_still_work():
    runs = [run("pp-c", "pure_pursuit", 10), run("ad", "adaptive_pure_pursuit", 11)]
    assert main_run_ids(runs) == {"pp-c", "ad"} | {runs[0]["id"]}
    assert main_run_ids([run("pp-c", "pure_pursuit", 10)]) == {"pp-c"}
    assert main_run_ids([]) == set()


def test_save_run_stores_the_adaptive_kind_with_its_settings_and_the_trace(tmp_path):
    settings = {"wide": {"lookahead_max": 40.0}, "narrow": {"lookahead_max": 40.0}, "narrow_below_width": 24.0}
    e = save_run("ad", "Adaptive Pure Pursuit", "adaptive_pure_pursuit", adaptive_pure_pursuit_factory, results_dir=tmp_path,
                 meta={"controller": settings})
    assert e["kind"] == "adaptive_pure_pursuit" and e["action_mode"] == "continuous" and e["controller"] == settings
    assert e["summary"]["completed"] == 3
    laps = json.loads((tmp_path / "ad" / f"laps_{benchmark.VERSION}.json").read_text(encoding="utf-8"))
    for lap in laps["laps"].values():  # 走行ログ（先読み距離・曲率）が残り、画面の再生が読む形（frames）は、そのまま
        assert set(lap["trace"]) == {"dt", "lookahead", "curvature", "speed"} and len(lap["trace"]["lookahead"]) > 10
        assert set(lap) == {"completed", "lap_time", "respawns", "frames", "trace"}
