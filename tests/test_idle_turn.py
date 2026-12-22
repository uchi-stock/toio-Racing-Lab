"""前に進まない旋回（ハンドルを切ってばかり）の減点（#108）のテスト。学習は実行しない。"""

import pytest

from toio_racer.environment.racing_env import RacingEnv
from toio_racer.environment.reward import RewardConfig, step_reward

BASE = dict(speed=0.0, lateral=0.0, heading=0.0, action_delta=0.0, off_track=False, finished=False)


def reward(cfg: RewardConfig, *, progress: float, turn: float) -> float:
    return step_reward(cfg, progress=progress, turn=turn, **BASE)


def test_turning_in_place_is_penalised_by_the_amount_turned():
    cfg = RewardConfig(idle_turn=0.3)
    none = reward(cfg, progress=0.0, turn=0.0)
    assert reward(cfg, progress=0.0, turn=1.0) == pytest.approx(none - 0.3)  # 90度のその場旋回
    assert reward(cfg, progress=0.0, turn=0.5) == pytest.approx(none - 0.15)  # 45度


def test_turning_while_moving_forward_is_penalised_less():
    cfg = RewardConfig(idle_turn=0.3)
    still = reward(cfg, progress=0.0, turn=1.0) - reward(cfg, progress=0.0, turn=0.0)
    half = reward(cfg, progress=0.5, turn=1.0) - reward(cfg, progress=0.5, turn=0.0)
    full = reward(cfg, progress=1.0, turn=1.0) - reward(cfg, progress=1.0, turn=0.0)
    assert still == pytest.approx(-0.3)
    assert half == pytest.approx(-0.15)  # 半分進んだら、減点も半分
    assert full == pytest.approx(0.0)  # 十分に進んでいれば、減点しない


def test_going_backwards_is_not_a_bigger_penalty():
    cfg = RewardConfig(idle_turn=0.3)
    delta = reward(cfg, progress=-1.0, turn=1.0) - reward(cfg, progress=-1.0, turn=0.0)
    assert delta == pytest.approx(-0.3)  # 後退しても、減点の上限は、その場旋回と同じ


def test_zero_weight_and_no_turn_keep_the_previous_reward():
    assert reward(RewardConfig(idle_turn=0.0), progress=0.0, turn=5.0) == reward(RewardConfig(idle_turn=0.3), progress=0.0, turn=0.0)
    # turn を渡さなければ（従来の呼び方）、今までと同じ
    assert step_reward(RewardConfig(), progress=0.2, **BASE) == step_reward(RewardConfig(idle_turn=0.0), progress=0.2, **BASE)
    assert RewardConfig().idle_turn == 0.3


def first_rewards(idle_turn: float, actions: list[int]) -> list[float]:
    env = RacingEnv(seeds=[3], randomize_start=False, action_mode="discrete", reward_config=RewardConfig(idle_turn=idle_turn))
    env.reset(seed=0)
    out = []
    for a in actions:
        _, r, term, trunc, _ = env.step(a)
        out.append(r)
        if term or trunc:
            break
    return out


def test_env_penalises_spinning_in_place_but_not_going_straight():
    spin_with, spin_without = first_rewards(0.3, [3])[0], first_rewards(0.0, [3])[0]
    assert spin_without - spin_with == pytest.approx(0.3, abs=0.01)  # 90度のその場旋回 → -0.3
    small_with, small_without = first_rewards(0.3, [11])[0], first_rewards(0.0, [11])[0]
    assert small_without - small_with == pytest.approx(0.15, abs=0.01)  # 45度 → -0.15
    fwd_with, fwd_without = first_rewards(0.3, [2])[0], first_rewards(0.0, [2])[0]
    assert fwd_with == pytest.approx(fwd_without, abs=1e-6)  # 直進は、向きが変わらない → 減点なし


def test_env_alternating_small_spins_keep_being_penalised():
    """左右の旋回を交互に繰り返しても、向きを変えた分は、積み重なって減点される（「ハンドルを切ってばかり」）。"""
    seq = [11, 12] * 5
    with_pen, without = sum(first_rewards(0.3, seq)), sum(first_rewards(0.0, seq))
    assert without - with_pen == pytest.approx(0.15 * 10, abs=0.05)


def test_env_curving_forward_is_penalised_less_than_spinning():
    gentle = first_rewards(0.0, [5])[0] - first_rewards(0.3, [5])[0]  # ゆるいカーブ
    spin = first_rewards(0.0, [3])[0] - first_rewards(0.3, [3])[0]
    assert 0.0 <= gentle < spin * 0.5
