"""先読みを動的に変えるPure Pursuit（#171 Phase 1）。学習は使わない。"""

import json

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.controller import pure_pursuit as pp_module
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


def test_main_runs_keep_the_best_adaptive_run_and_a_single_baseline_as_a_third_kind():
    runs = [
        run("pp-d", "pure_pursuit", 18, "discrete"), run("pp-c", "pure_pursuit", 10),
        run("ppo-d", "ppo", 30, "discrete"), run("ad-1", "adaptive_pure_pursuit", 11), run("ad-2", "adaptive_pure_pursuit", 10.5),
    ]
    assert main_run_ids(runs) == {"ppo-d", "pp-d", "ad-2"}  # PPO＋同じ方式の基準（1種類だけ。#228）、先読み調整


def test_residual_ppo_is_compared_with_the_rule_baseline_not_a_stray_one():
    # 規則からの修正を学習するPPO（#171 Phase 3c）の基準は、規則そのもの（先読み距離と目標速度を規則で決める基準）
    runs = [
        run("pp-c", "pure_pursuit", 10), run("pp-las", "pure_pursuit", 11.65, "lookahead_speed"),
        run("ppo-r", "ppo", 11.0, "lookahead_speed_residual"),
    ]
    assert main_run_ids(runs) == {"ppo-r", "pp-las"}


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
    assert e["summary"]["completed"] == 2  # オーバルは、走らせるが、合計・完走数には入れない（#632）
    laps = json.loads((tmp_path / "ad" / f"laps_{benchmark.VERSION}.json").read_text(encoding="utf-8"))
    for lap in laps["laps"].values():  # 走行ログ（先読み距離・曲率）が残り、画面の再生が読む形（frames）は、そのまま
        assert set(lap["trace"]) == {"dt", "lookahead", "curvature", "speed"} and len(lap["trace"]["lookahead"]) > 10
        assert set(lap) == {"completed", "lap_time", "respawns", "frames", "trace"}


# --- 目標速度（#171 Phase 3）---

def test_brake_window_zero_keeps_the_fixed_speed_rule():
    """brake_window=0（既定）は、固定版と同じ式。先のカーブを見ない。"""
    t = circle(radius=100.0)
    a = AdaptivePurePursuit(t, brake_window=0.0)
    f = AdaptivePurePursuit(t)
    pose = (100.0, 0.0, np.pi / 2, 50.0)
    assert a.plan(*pose)[0] == f.plan(*pose)[0]


def test_braking_starts_before_the_curve_not_inside_it():
    """直線の終わりで、先のカーブを見る設定のほうが、手前から遅くなる。"""
    pts = [[x, 0.0] for x in np.arange(0.0, 200.0, 5.0)] + [[200.0 + 60 * np.sin(a), 60 - 60 * np.cos(a)] for a in np.linspace(0.05, np.pi / 2, 20)]
    t = Track(np.array(pts), 30.0, closed=False)
    pose = (160.0, 0.0, 0.0, 60.0)  # 直線の上。カーブの入口は、40ユニット先
    blind = AdaptivePurePursuit(t, speed_ratio=1.0, curve_slowdown=20.0, brake_window=0.0)
    seeing = AdaptivePurePursuit(t, speed_ratio=1.0, curve_slowdown=20.0, brake_window=60.0)
    assert seeing.plan(*pose)[0] < blind.plan(*pose)[0]
    far = (20.0, 0.0, 0.0, 60.0)  # カーブがまだ遠いときは、同じ（直線では速く走る）
    assert seeing.plan(*far)[0] == pytest.approx(blind.plan(*far)[0])


def test_negative_brake_window_is_rejected():
    with pytest.raises(ValueError):
        AdaptivePurePursuit(circle(), brake_window=-1.0)


def test_published_adaptive_settings_use_the_faster_speed_rule_and_still_finish_without_off_track():
    """採用した速度のルールは、固定コース3本（v7。設定を探したコース）で、固定版より速く、コースアウト0で完走する（この条件の外は、docsの記録）。"""
    from toio_racer.learning import evaluate as ev
    from toio_racer.learning.replay import run_lap

    for key in ("speed_ratio", "curve_slowdown", "brake_window"):
        assert key in pp_module.ADAPTIVE_WIDE and key in pp_module.ADAPTIVE_NARROW
    total_fixed = total_adaptive = 0.0
    for c in benchmark.load(benchmark.path_for("v7")):
        fixed = run_lap(ev.pure_pursuit_factory, c["track"], "continuous", "none", "respawn", c.get("vehicle_params"))
        adaptive = run_lap(ev.adaptive_pure_pursuit_factory, c["track"], "continuous", "none", "respawn", c.get("vehicle_params"))
        assert adaptive["completed"] and adaptive["respawns"] == 0
        total_fixed += fixed["lap_time"]
        total_adaptive += adaptive["lap_time"]
    assert total_adaptive < total_fixed * 0.9  # 固定版の合計の、9割未満
