"""アウト・イン・アウトのパラメーター（#561）。学習は実行しない（#25）。"""

import numpy as np
import pytest

from toio_racer.controller.pure_pursuit import AdaptivePurePursuit, PurePursuit
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.environment.reward import RewardConfig, edge_closeness, inner_closeness, step_reward
from toio_racer.simulator.racing_line import LINE_OFFSET_MAX, racing_line_offset
from toio_racer.simulator.track import Track

BASE = dict(progress=0.5, speed=0.5, lateral=0.0, heading=0.0, action_delta=0.0, off_track=False, finished=False)


def test_offset_is_outside_at_entry_inside_at_apex_outside_at_exit():
    # 左カーブ（曲がりが正）: 入口は外（右、負）、頂点は内（左、正）、出口は外（負）
    assert racing_line_offset(0.0, 0.0, 0.8) < -0.3  # 入口: 前方にカーブ
    assert racing_line_offset(0.2, 0.8, 0.2) > 0.3  # 頂点: いま曲がっている
    assert racing_line_offset(0.8, 0.0, 0.0) < -0.3  # 出口: 後方で曲がっていた
    assert racing_line_offset(0.0, 0.0, 0.0) == 0.0  # 直線は中心
    # 右カーブは対称
    assert racing_line_offset(0.0, 0.0, -0.8) == pytest.approx(-racing_line_offset(0.0, 0.0, 0.8))
    assert racing_line_offset(-0.2, -0.8, -0.2) == pytest.approx(-racing_line_offset(0.2, 0.8, 0.2))
    # 上限を超えない（境界に寄せ切らない）
    assert abs(racing_line_offset(0.0, 5.0, 0.0)) <= LINE_OFFSET_MAX


def test_defaults_keep_the_old_reward():
    cfg = RewardConfig()
    assert cfg.racing_line == 0.0 and cfg.edge_start == 0.6
    # 既定では、理想ラインのずれがあっても報酬は変わらない
    assert step_reward(cfg, line_offset=0.8, **BASE) == step_reward(cfg, **BASE)
    # 古い設定（新しい項目が無い）も読める
    old = {k: v for k, v in cfg.to_dict().items() if k not in ("racing_line", "edge_start")}
    assert RewardConfig(**old).racing_line == 0.0 and RewardConfig(**old).edge_start == 0.6


def test_racing_line_moves_the_lateral_reference():
    cfg = RewardConfig(racing_line=1.0)
    on_line = step_reward(cfg, lateral=0.8, line_offset=0.8, **{k: v for k, v in BASE.items() if k != "lateral"})
    on_center = step_reward(cfg, lateral=0.0, line_offset=0.8, **{k: v for k, v in BASE.items() if k != "lateral"})
    assert on_line > on_center  # 理想ライン上では減点が無く、中心線上では減点される
    half = RewardConfig(racing_line=0.5)
    mid = step_reward(half, lateral=0.4, line_offset=0.8, **{k: v for k, v in BASE.items() if k != "lateral"})
    assert mid == pytest.approx(on_line)  # 強さの分だけ基準が移る


def test_edge_start_moves_where_the_edge_penalty_begins():
    assert edge_closeness(0.8) > 0.0  # 既定0.6では、0.8は近いと見なされる
    assert edge_closeness(0.8, edge_start=0.85) == 0.0  # 0.85へ上げると、通常のライン取りでは罰せられない
    assert edge_closeness(0.95, edge_start=0.85) > 0.0  # 壁に近づけば効く
    assert inner_closeness(16.0, 20.0, 0.6) > 0.0
    assert inner_closeness(16.0, 20.0, 0.6, edge_start=0.85) == 0.0  # 頂点のクリッピング（0.8）を罰しない


def capsule():
    # 直線と半円（左カーブ）のカプセル型。直線は y=0 を東へ、半円の中心は (200, 50)、半径50
    straight = np.stack([np.linspace(0, 200, 41), np.zeros(41)], axis=1)
    ang = np.linspace(-np.pi / 2, np.pi / 2, 61)
    arc = np.stack([200 + 50 * np.cos(ang), 50 + 50 * np.sin(ang)], axis=1)
    back = np.stack([np.linspace(200, 0, 41), np.full(41, 100.0)], axis=1)
    ang2 = np.linspace(np.pi / 2, 3 * np.pi / 2, 61)
    arc2 = np.stack([50 * np.cos(ang2), 50 + 50 * np.sin(ang2)], axis=1)
    return Track(np.vstack([straight, arc[1:], back[1:], arc2[1:-1]]), 40.0, closed=True)


def test_pure_pursuit_target_moves_to_the_racing_line():
    track = capsule()
    plain = PurePursuit(track)
    lined = PurePursuit(track, line_strength=1.0)
    # 入口の手前（s=140、半円は s=200 から）: 目標点は外側（右＝南、y<0）へずれる
    assert plain._target(140.0, 0.0)[1] == pytest.approx(0.0, abs=1.0)
    assert lined._target(140.0, 0.0)[1] < -5.0
    # 頂点（s=200+78.5、点は (250, 50)）: 目標点は内側（西、x<250）へずれる
    assert plain._target(278.5, 0.0)[0] == pytest.approx(250.0, abs=1.0)
    assert lined._target(278.5, 0.0)[0] < 245.0
    adaptive = AdaptivePurePursuit(track, line_strength=1.0)
    assert adaptive._target(278.5, 0.0)[0] < 245.0


def test_env_reports_offset_and_uses_it_only_when_enabled():
    env = RacingEnv(seeds=[3], randomize_start=False, reward_config=RewardConfig(racing_line=1.0, edge_start=0.85))
    env.reset(seed=0)
    _, _, _, _, info = env.step(np.zeros(2, dtype=np.float32))
    assert -LINE_OFFSET_MAX <= info["racing_line_offset"] <= LINE_OFFSET_MAX
    env_off = RacingEnv(seeds=[3], randomize_start=False)
    env_off.reset(seed=0)
    _, _, _, _, info_off = env_off.step(np.zeros(2, dtype=np.float32))
    assert info_off["racing_line_offset"] == 0.0
