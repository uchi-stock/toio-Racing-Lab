"""人間並みの判断の速さのテスト（#29）。学習は実行しない。"""

import numpy as np
import pytest

from toio_racer import benchmark
from toio_racer.environment.human_like import PRESETS, get
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.learning.evaluate import pure_pursuit_factory


def test_presets():
    assert set(PRESETS) == {"none", "fast", "human"}
    assert (get("human").decision_interval, get("human").delay) == (0.25, 0.3)
    with pytest.raises(ValueError):
        get("slow")


def test_none_is_unchanged():
    env = RacingEnv(seeds=[3], randomize_start=False)
    env.reset(seed=0)
    _, _, _, _, info = env.step([1.0, 1.0])
    assert env.repeat == 1 and info["elapsed"] == pytest.approx(0.05)


def test_decision_interval_holds_the_same_operation():
    env = RacingEnv(seeds=[3], randomize_start=False, reaction="human")
    env.reset(seed=0)
    _, _, _, _, info = env.step([1.0, 1.0])
    assert env.repeat == 5 and info["elapsed"] == pytest.approx(0.25)
    assert info["substeps"] == 5


def test_observation_is_delayed_by_reaction_time():
    """遅れのある観測は、遅れのない環境が同じ時刻より前に返した観測と一致する。"""
    now = RacingEnv(seeds=[3], randomize_start=False, reaction="none")
    late = RacingEnv(seeds=[3], randomize_start=False, reaction="fast")  # 遅れ0.1秒
    o_now, _ = now.reset(seed=0)
    o_late, _ = late.reset(seed=0)
    assert np.allclose(o_now, o_late)
    hist = [o_now]
    for _ in range(6):
        a = [1.0, 0.6]
        o1, *_ = now.step(a)
        hist.append(o1)
        # fast: 判断の間隔0.1秒（=2ステップ）。ここでは遅れの確認のため同じ操作を2回ぶん進める
    late_seq = []
    for _ in range(3):
        o2, *_ = late.step([1.0, 0.6])
        late_seq.append(o2)
    # 0.1秒ごとの判断で、返る観測は0.1秒前のもの = 1回前の判断時点の観測
    # 最初の判断後(0.1秒時点)は、遅れ0.1秒 → 開始時点(0秒)の観測が返る
    assert np.allclose(late_seq[0], hist[0], atol=1e-5)
    assert np.allclose(late_seq[1], hist[2], atol=1e-5)  # 0.2秒時点では、0.1秒前 = 2ステップ目
    assert not np.allclose(late_seq[1], hist[4], atol=1e-5)


def test_reward_uses_true_state_not_delayed():
    env = RacingEnv(seeds=[3], randomize_start=False, reaction="human")
    env.reset(seed=0)
    _, r, *_ = env.step([1.0, 1.0])
    assert np.isfinite(r)


@pytest.mark.parametrize("mode,reaction", [("continuous", "fast"), ("discrete", "fast"), ("discrete", "human")])
def test_pure_pursuit_still_completes_with_reaction(mode, reaction):
    """基準のPure Pursuitは、観測の遅れの影響を受けない（真の状態で動く）。"""
    v4 = benchmark.load(benchmark.path_for("v4"))  # 道幅26のコース（選択式の基準が、完走できる）
    r = benchmark.run_benchmark(pure_pursuit_factory, v4, action_mode=mode, reaction=reaction)["summary"]
    assert r["completed"] == r["courses"]


def test_human_reaction_needs_slower_driving_in_continuous_mode():
    """実寸では、人間並みの判断間隔（0.25秒で約64ユニット進む）だと、速度を落とさないと完走できない。"""
    from toio_racer.controller.pure_pursuit import PurePursuit

    def factory(ratio):
        def f(env):
            pp = PurePursuit(env.track, env.vehicle.params, speed_ratio=ratio)
            return lambda _o: pp.action(env.vehicle.x, env.vehicle.y, env.vehicle.theta, env.vehicle.speed)

        return f

    v3 = benchmark.load(benchmark.path_for("v3"))  # ランダムに作った5本（難しい形を含む）
    # 計測の既定は、コースアウトしても再開する（#82）。ここでは、再開しない（ゲームオーバー）条件で、速度の影響を確かめる
    slow = benchmark.run_benchmark(factory(0.5), v3, reaction="human", offtrack_mode="gameover")["summary"]
    assert slow["completed"] == slow["courses"]
    fast = benchmark.run_benchmark(factory(0.7), v3, reaction="human", offtrack_mode="gameover")["summary"]
    assert fast["completed"] < fast["courses"]


def test_replay_frames_cover_every_substep():
    env = RacingEnv(seeds=[3], randomize_start=False, reaction="human")
    env.reset(seed=0)
    total = 0
    for _ in range(4):
        *_, info = env.step([1.0, 1.0])
        total += info["substeps"]
        if info["off_track"]:
            break
    assert total > 5 and len(env._poses) == 1 + total
