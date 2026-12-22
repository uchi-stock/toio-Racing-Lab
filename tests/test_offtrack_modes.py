"""コースアウト時の挙動（#11）のテスト。学習は実行しない。"""

import math

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.environment.racing_env import SPIN_SHARE, RacingEnv
from toio_racer.environment.reward import RewardConfig
from toio_racer.learning.evaluate import evaluate, pure_pursuit_factory


def drive_straight(env, steps=400):
    env.reset(seed=0)
    last = {}
    for _ in range(steps):
        _, _, term, trunc, last = env.step([1.0, 1.0])
        if term or trunc:
            break
    return last, term


def test_gameover_is_default_and_ends_at_first_off_track():
    env = RacingEnv(seeds=[3], randomize_start=False)
    info, term = drive_straight(env)
    assert term and info["off_track"] and info["off_track_events"] == 1 and info["respawns"] == 0


def test_respawn_puts_the_car_back_on_the_centerline_and_adds_penalty():
    env = RacingEnv(seeds=[3], randomize_start=False, offtrack_mode="respawn", max_respawns=3)
    env.reset(seed=0)
    elapsed_before = None
    for _ in range(400):
        _, _, term, trunc, info = env.step([1.0, 1.0])
        if info["respawns"] == 1:
            break
    assert info["respawns"] == 1 and not term and not info["off_track"]
    s, lateral, *_ = env.track.project(env.vehicle.pos)
    assert abs(lateral) < 1e-6  # 中心線上
    assert env.vehicle.speed == pytest.approx(0.0)
    heading = env.track.heading_at(s)
    assert math.cos(env.vehicle.theta - heading) == pytest.approx(1.0, abs=1e-6)
    assert info["elapsed"] >= env.respawn_penalty  # 停止時間がタイムに入る


def test_respawn_gives_up_after_the_limit():
    env = RacingEnv(seeds=[3], randomize_start=False, offtrack_mode="respawn", max_respawns=2)
    info, term = drive_straight(env, steps=2000)
    assert term and info["respawns"] == 2 and info["off_track_events"] == 3


def test_respawn_has_no_limit_by_default_and_ends_only_by_finish_or_time_limit():
    """再開の回数に、上限は無い（#134）。終わるのは、完走か、制限時間のとき。"""
    env = RacingEnv(seeds=[3], randomize_start=False, offtrack_mode="respawn")
    assert env.max_respawns is None
    env.reset(seed=0)
    respawns, truncated, terminated, info = 0, False, False, {}
    for _ in range(5000):  # 壁に向かって走り続ける（毎回コースアウトする）
        _, _, terminated, truncated, info = env.step([1.0, 1.0])
        if terminated or truncated:
            break
    assert info["respawns"] > 3  # 以前の上限（3回）を、超えて続く
    # 終わったのは、完走したとき（コースアウトの回数では、終わらない）。壁に向かって走り続けても、再開を重ねて完走できる。
    # そのぶん、再開のたびに2秒がタイムに足される（コースアウトで損をする設計）。完走だけでは、うまさを測れない（コースアウトの回数・タイムを見る）
    assert terminated and not truncated and info["is_success"]


def test_spin_is_recorded_for_replay():
    env = RacingEnv(seeds=[3], randomize_start=False, offtrack_mode="respawn")
    env.reset(seed=0)
    for _ in range(400):
        *_, info = env.step([1.0, 1.0])
        if info["respawns"]:
            break
    n = round(env.respawn_penalty / env.sub_dt)
    frames = np.array(env._poses[-n:])
    n_spin = round(n * SPIN_SHARE)
    spin, move = frames[:n_spin], frames[n_spin:]
    # 前半: コースアウトした地点で、その場で1回転する（中心線へは、まだ移動しない）
    assert np.allclose(spin[:, 0], spin[0, 0]) and np.allclose(spin[:, 1], spin[0, 1])
    assert spin[-1, 2] - spin[0, 2] > 2 * math.pi * 0.9
    _, lateral_at_spin, *_ = env.track.project(np.array(spin[0, :2]))
    assert abs(lateral_at_spin) > env.track.half_width  # 道の外
    # 後半: 中心線の上へ移動し、最後は、中心線の上で、コースの向きを向く
    assert len(move) == n - n_spin and len(move) > 0
    assert np.linalg.norm(move[0, :2] - spin[-1, :2]) < np.linalg.norm(spin[-1, :2] - move[-1, :2])  # 少しずつ近づく
    s, lateral_end, *_ = env.track.project(np.array(move[-1, :2]))
    assert abs(lateral_end) < 0.01
    assert math.cos(move[-1, 2] - env.track.heading_at(s)) > 0.999
    # 再開の停止時間は、これまでどおり（スピンと移動の合計）
    assert n * env.sub_dt == pytest.approx(env.respawn_penalty)


def test_invalid_mode_rejected():
    with pytest.raises(ValueError):
        RacingEnv(seeds=[3], offtrack_mode="spin")


def test_pure_pursuit_never_respawns_so_times_are_unchanged():
    a = benchmark.run_benchmark(pure_pursuit_factory)["summary"]
    b = benchmark.run_benchmark(pure_pursuit_factory, offtrack_mode="respawn")["summary"]
    assert a == b


def test_evaluate_counts_every_off_track_event():
    def straight(env):
        return lambda obs: np.array([1.0, 1.0])

    r = evaluate(straight, [3], offtrack_mode="respawn")
    # 再開の上限が無いため（#134）、再開を重ねて完走する。コースアウトは、再開した分も、全て数える
    assert r["off_track_count"] >= 2 and r["completion_rate"] == 1.0


def test_benchmark_and_replay_respawn_by_default_with_a_longer_time_limit():
    """アプリに載る結果（計測・再生）は、コースアウトしたらスピンして再開し、制限時間が長い（#82）。学習は、そのまま。"""
    from toio_racer.learning.replay import run_lap

    assert benchmark.OFFTRACK_MODE == "respawn"
    assert benchmark.TIME_LIMIT_RATIO < 0.25  # 環境の既定（25%）より、長い
    assert benchmark.TIME_LIMIT_RATIO == pytest.approx(0.1 / 2.25)  # 以前（10%）の2.25倍の長さ（#112で1.5倍、#129でさらに1.5倍）
    track = benchmark.load()[0]["track"]
    straight = lambda env: (lambda obs: np.array([1.0, 1.0]))  # noqa: E731
    lap = run_lap(straight, track)  # コースアウトしても、すぐには終わらない
    assert lap["respawns"] >= 1
    train = RacingEnv(tracks=[track])  # 学習の環境は、今までどおり
    assert train.offtrack_mode == "gameover" and train.time_limit_ratio == 0.25


def test_time_limit_ratio_lengthens_the_limit():
    track = benchmark.load()[0]["track"]
    base = RacingEnv(tracks=[track], randomize_start=False)
    longer = RacingEnv(tracks=[track], randomize_start=False, time_limit_ratio=0.1)
    base.reset(seed=0)
    longer.reset(seed=0)
    assert longer._max_time == pytest.approx(base._max_time * 2.5, rel=0.02)
    with pytest.raises(ValueError):
        RacingEnv(tracks=[track], time_limit_ratio=0.0)


def _first_respawn_reward(time_loss: float) -> float:
    cfg = RewardConfig(respawn_time_loss=time_loss)
    env = RacingEnv(seeds=[3], randomize_start=False, offtrack_mode="respawn", max_respawns=3, reward_config=cfg)
    env.reset(seed=0)
    for _ in range(400):
        _, reward, _, _, info = env.step([1.0, 1.0])
        if info["respawns"] == 1:
            return reward
    raise AssertionError("再開しなかった")


def test_respawn_loses_reward_in_proportion_to_the_stopped_time():
    """再開の減点は、停止した時間に比例する（時間のロスで損をする。#88）。"""
    base = _first_respawn_reward(0.0)
    with_loss = _first_respawn_reward(10.0)
    penalty = RacingEnv(seeds=[3], offtrack_mode="respawn").respawn_penalty
    assert base - with_loss == pytest.approx(10.0 * penalty)


def test_default_respawn_loss_keeps_the_previous_value():
    # 従来の「コースアウトの罰の20%」と同じ（2秒 × 10 = 20）
    cfg = RewardConfig()
    assert cfg.respawn_time_loss * 2.0 == pytest.approx(-cfg.off_track_penalty * 0.2)


def test_training_and_evaluation_default_to_respawn():
    import inspect

    from toio_racer.learning import train as train_mod
    from toio_racer.learning.evaluate import evaluate

    assert inspect.signature(train_mod.train).parameters["offtrack_mode"].default == "respawn"
    assert inspect.signature(evaluate).parameters["offtrack_mode"].default == "respawn"
    assert train_mod.TRAIN_MAX_RESPAWNS is None  # 学習も、計測と同じ、上限なし（#134）


def test_standing_still_costs_reward_through_the_time_cost():
    """その場で回り続けても、時間がかかるぶん損をする（#93）。動かない方策が得にならない。"""
    def idle_reward(time_cost: float) -> float:
        env = RacingEnv(seeds=[3], randomize_start=False, action_mode="discrete", reward_config=RewardConfig(time_cost=time_cost, idle_turn=0.0))  # 旋回の減点（#108）は、別のテストで見る
        env.reset(seed=0)
        total = 0.0
        for k in range(10):
            _, r, term, trunc, _ = env.step(11 if k % 2 == 0 else 12)  # 45度の旋回を、左・右と交互に（その場から動かない）
            total += r
        return total

    assert idle_reward(0.0) == pytest.approx(0.0, abs=0.5)  # 時間の減点が無いと、動かなくても、ほぼ損をしない
    assert idle_reward(0.1) < idle_reward(0.0) - 0.8  # 10回で、約 -1.0（0.1 × 10）損をする


def test_time_cost_is_positive_net_when_moving_fast():
    env = RacingEnv(seeds=[3], randomize_start=False, action_mode="discrete")
    env.reset(seed=0)
    _, r, term, trunc, info = env.step(2)  # いちばん速い前進
    assert not term and info["speed"] > 0
    assert r > 0  # いちばん速い前進は、時間の減点（0.1）より、前進の報酬が大きい



def test_training_time_limit_matches_the_app_benchmark():
    """学習の制限時間は、アプリの計測と同じ長さ。遅いAIも、完走のボーナスを経験できる（#93）。"""
    from toio_racer import benchmark
    from toio_racer.learning import train as train_mod

    assert train_mod.TRAIN_TIME_LIMIT_RATIO == benchmark.TIME_LIMIT_RATIO


def test_time_limit_is_two_and_a_quarter_times_longer_than_before():
    """制限時間は、以前（10%）の2.25倍（#112で1.5倍、#129でさらに1.5倍）。制限時間は、コースの長さ ÷ (比 × 最高速度 × 刻み) で決まる。"""
    track = benchmark.load()[0]["track"]
    old = RacingEnv(tracks=[track], time_limit_ratio=0.1)
    new = RacingEnv(tracks=[track], time_limit_ratio=benchmark.TIME_LIMIT_RATIO)
    old.reset(seed=0)
    new.reset(seed=0)
    assert new._max_time == pytest.approx(old._max_time * 2.25, rel=0.02)  # 打ち切りの上乗せの端数を除いて
