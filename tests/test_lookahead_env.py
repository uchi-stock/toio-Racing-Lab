"""PPOが先読み距離だけを決める操作モード（lookahead）。#171 Phase 2。学習は、動かさない（#25）。"""

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.controller.pure_pursuit import LOOKAHEAD_RANGE
from toio_racer.environment import racing_env
from toio_racer.environment.observation import OBS_DIM
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.learning.evaluate import evaluate, pure_pursuit_factory
from toio_racer.learning.replay import run_lap


def oval_course() -> dict:
    return next(c for c in benchmark.load() if c["id"] == "oval")


def make_env(**kw) -> RacingEnv:
    return RacingEnv(tracks=[oval_course()["track"]], randomize_start=False, action_mode="lookahead", offtrack_mode="respawn", **kw)


def test_spaces_are_one_dimensional_action_and_fifteen_dimensional_observation():
    env = make_env()
    assert env.action_space.shape == (1,)
    assert env.observation_space.shape == (OBS_DIM + 2,)
    obs, _ = env.reset(seed=0)
    assert obs.shape == (OBS_DIM + 2,)
    assert obs.dtype == np.float32
    assert env.observation_space.contains(obs)
    assert not env.discrete and env.lookahead


def test_other_modes_are_unchanged():
    env = RacingEnv(tracks=[oval_course()["track"]], action_mode="continuous")
    obs, _ = env.reset(seed=0)
    assert obs.shape == (OBS_DIM,)
    assert env.lookahead is False and env._pp is None and env.action_space.shape == (2,)
    with pytest.raises(ValueError, match="lookahead"):
        RacingEnv(action_mode="nope")


def test_action_maps_to_the_lookahead_range_and_extremes_are_clipped():
    env = make_env()
    env.reset(seed=0)
    lo, hi = LOOKAHEAD_RANGE
    assert env.lookahead_for_action(-1.0) == pytest.approx(lo)
    assert env.lookahead_for_action(1.0) == pytest.approx(hi)
    assert env.lookahead_for_action(0.0) == pytest.approx((lo + hi) / 2)
    assert env.lookahead_for_action(1e9) == pytest.approx(hi)  # 異常な値でも、範囲に収まる
    assert env.lookahead_for_action(-1e9) == pytest.approx(lo)
    assert env.lookahead_for_action(float("nan")) == pytest.approx((lo + hi) / 2)
    for ld in (lo, 20.0, 33.3, hi):
        assert env.lookahead_for_action(env.action_for_lookahead(ld)) == pytest.approx(ld)


def test_step_reports_the_chosen_lookahead_and_survives_abnormal_actions():
    env = make_env()
    env.reset(seed=0)
    lo, hi = LOOKAHEAD_RANGE
    for a in (1.0, -1.0, 0.3, float("nan"), 1e9, -1e9, float("inf")):
        obs, reward, term, trunc, info = env.step(np.array([a], dtype=np.float32))
        assert lo - 1e-9 <= info["lookahead"] <= hi + 1e-9
        assert np.isfinite(obs).all() and np.isfinite(reward)
        assert env.observation_space.contains(obs)
        if term or trunc:
            break


def test_observation_carries_current_lookahead_and_bend_ahead():
    env = make_env()
    env.reset(seed=0)
    obs, *_ = env.step(np.array([0.5], dtype=np.float32))
    assert obs[OBS_DIM] == pytest.approx(0.5)  # いまの先読み（行動と同じ尺度）
    assert 0.0 <= obs[OBS_DIM + 1] <= 1.0  # 前方の曲がり


def test_lookahead_change_is_penalised_slightly(monkeypatch):
    def total(penalty: float) -> float:
        monkeypatch.setattr(racing_env, "LOOKAHEAD_DELTA_PENALTY", penalty)
        env = make_env()
        env.reset(seed=0)
        r = 0.0
        for i in range(20):  # 先読みを、大きく、行ったり来たりさせる
            _, rew, term, trunc, _ = env.step(np.array([1.0 if i % 2 else -1.0], dtype=np.float32))
            r += rew
            if term or trunc:
                break
        return r

    assert total(racing_env.LOOKAHEAD_DELTA_PENALTY) < total(0.0)  # 同じ走りでも、急な変化のぶん、少なくなる


def test_rule_based_lookahead_baseline_finishes_a_lap_in_the_action_space():
    # B（規則で先読みを決める）を、lookahead の行動の形で。PPOの比較対象
    env = make_env()
    obs, _ = env.reset(seed=0)
    act = pure_pursuit_factory(env)
    term = trunc = False
    info: dict = {}
    while not (term or trunc):
        obs, _, term, trunc, info = env.step(act(obs))
    assert info["is_success"] and info["respawns"] == 0
    assert env.lookahead_trace  # 走行ログ（先読み距離・曲率・速さ）が残る


def test_evaluate_and_replay_work_unchanged_with_the_new_mode():
    r = evaluate(pure_pursuit_factory, [0], action_mode="lookahead")
    assert r["completion_rate"] == 1.0
    lap = run_lap(pure_pursuit_factory, oval_course()["track"], "lookahead")
    assert lap["completed"] and lap["frames"]
    assert lap["trace"]["lookahead"] and len(lap["trace"]["lookahead"]) == len(lap["trace"]["speed"])
    lo, hi = LOOKAHEAD_RANGE
    assert all(lo <= x <= hi for x in lap["trace"]["lookahead"])  # 異常な値でも、範囲に収まる


def test_relocate_forgets_the_search_hint_and_override_is_clipped_to_the_range():
    env = make_env()
    env.reset(seed=0)
    env.step(np.array([0.0], dtype=np.float32))
    assert env._pp._seg is not None  # 走ると、中心線の探索の手がかりを持つ
    env._pp.relocate()
    assert env._pp._seg is None  # 再開で、位置が飛んだときは、手がかりを捨てる
    env._pp.lookahead_override = 1e9  # 異常な値を直接渡しても、制御の側でも、範囲に収める
    v = env.vehicle
    env._pp.action(v.x, v.y, v.theta, v.speed)
    assert env._pp.trace[-1][0] == pytest.approx(LOOKAHEAD_RANGE[1], abs=0.1)
