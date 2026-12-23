"""報酬の見直し（#179）: コースアウトと別の、境界への接近の減点。学習は実行しない（#25）。"""

import numpy as np
import pytest

from toio_racer.environment.racing_env import RacingEnv
from toio_racer.environment.reward import (
    EDGE_START,
    INNER_BEND_FULL,
    RewardConfig,
    edge_closeness,
    inner_closeness,
    step_reward,
)
from toio_racer.learning.evaluate import evaluate, pure_pursuit_factory
from toio_racer.simulator.track import Track

BASE = dict(progress=0.5, speed=0.5, lateral=0.0, heading=0.0, action_delta=0.0, off_track=False, finished=False)


def circle(radius=100.0, n=240, ccw=True, width=40.0):
    t = np.linspace(0.0, 2 * np.pi, n, endpoint=False)
    sign = 1.0 if ccw else -1.0
    pts = np.stack([radius * np.cos(t), sign * radius * np.sin(t)], axis=1)
    return Track(pts, width, closed=True)


def test_edge_closeness_is_zero_in_the_middle_and_grows_toward_the_edge():
    assert edge_closeness(0.0) == 0.0
    assert edge_closeness(EDGE_START) == 0.0  # ここまでは、近いと見なさない
    assert 0.0 < edge_closeness(0.8) < edge_closeness(0.9) < edge_closeness(1.0) == 1.0
    assert edge_closeness(-0.9) == edge_closeness(0.9)  # 左右どちらの境界でも同じ


def test_edge_closeness_stays_in_range_even_for_abnormal_values():
    for v in (5.0, -5.0, float("inf")):
        assert 0.0 <= edge_closeness(v) <= 1.0


def test_inner_closeness_only_on_the_inside_of_a_corner():
    # 左カーブ（bend>0）の内側は、左（lateral>0）
    inside = inner_closeness(+16.0, 20.0, +0.6)
    assert inside > 0.0
    assert inner_closeness(-16.0, 20.0, +0.6) == 0.0  # 外側は、0（外側へ膨らむのは、別の項目の仕事）
    assert inner_closeness(+16.0, 20.0, -0.6) == 0.0  # 右カーブでは、左が外側
    assert inner_closeness(-16.0, 20.0, -0.6) == inside  # 右カーブの内側は、右（対称）
    assert inner_closeness(+16.0, 20.0, 0.0) == 0.0  # 直線は、内側が無い


def test_inner_closeness_does_not_penalize_running_on_the_inside_itself():
    assert inner_closeness(+10.0, 20.0, +0.6) == 0.0  # 内側でも、離れていれば、減点しない（レーシングラインを妨げない）


def test_inner_closeness_scales_with_how_sharp_the_corner_is():
    sharp = inner_closeness(+18.0, 20.0, INNER_BEND_FULL)
    gentle = inner_closeness(+18.0, 20.0, INNER_BEND_FULL / 4)
    assert gentle == pytest.approx(sharp / 4)
    assert inner_closeness(+18.0, 20.0, INNER_BEND_FULL * 5) == sharp  # 満額より急でも、増えない


def test_signed_bend_follows_the_turning_direction():
    ccw, cw = circle(ccw=True), circle(ccw=False)
    # 半径100で60先: 約0.6rad（区間数が切り上がるので、少し大きい）。左が正
    assert ccw.signed_bend_ahead(0.0, 60.0) == pytest.approx(0.6, rel=0.1)
    assert cw.signed_bend_ahead(0.0, 60.0) == pytest.approx(-0.6, rel=0.1)
    assert ccw.bend_ahead(0.0, 60.0) == pytest.approx(abs(cw.signed_bend_ahead(0.0, 60.0)))


def test_the_new_terms_are_separate_from_the_off_track_penalty():
    cfg = RewardConfig()
    near = step_reward(cfg, edge=0.5, inner=0.5, **BASE)
    far = step_reward(cfg, **BASE)
    assert far - near == pytest.approx(cfg.edge_proximity * 0.5 + cfg.inner_proximity * 0.5)
    # コースアウトは、独立した大きな減点。近さは、関係しない
    assert step_reward(cfg, edge=1.0, inner=1.0, **{**BASE, "off_track": True}) == cfg.off_track_penalty
    # 重みを0にすれば、これらの項目は無効（古い結果の設定と同じ）
    off = RewardConfig(edge_proximity=0.0, inner_proximity=0.0)
    assert step_reward(off, edge=1.0, inner=1.0, **BASE) == step_reward(off, **BASE)


def test_old_reward_settings_without_the_new_keys_are_read_as_defaults_of_the_dataclass():
    # 古い保存済みの設定（新しい項目が無い）でも、読める。重みの扱い（0として読むか）は、画面側で決める
    old = {k: v for k, v in RewardConfig().to_dict().items() if k not in ("edge_proximity", "inner_proximity")}
    assert RewardConfig(**old).edge_proximity == RewardConfig().edge_proximity


def test_env_reports_the_closeness_and_it_is_zero_on_the_center_line():
    env = RacingEnv(seeds=[3], randomize_start=False)
    env.reset(seed=0)
    _, _, _, _, info = env.step(np.zeros(2, dtype=np.float32))
    assert info["edge_closeness"] == 0.0 and info["inner_closeness"] == 0.0


def test_env_penalizes_hugging_the_edge_but_not_driving_in_the_middle():
    def run(offset_ratio: float, cfg: RewardConfig) -> float:
        env = RacingEnv(seeds=[3], randomize_start=False, reward_config=cfg)
        env.reset(seed=0)
        half = env.track.half_width
        n = np.array([-np.sin(env.vehicle.theta), np.cos(env.vehicle.theta)])
        env.vehicle.x += n[0] * half * offset_ratio
        env.vehicle.y += n[1] * half * offset_ratio
        env.reset  # noqa: B018 位置だけ動かす（コースは同じ）
        return env.step(np.zeros(2, dtype=np.float32))[1]

    with_terms = RewardConfig(edge_proximity=1.0, inner_proximity=1.0)
    without = RewardConfig(edge_proximity=0.0, inner_proximity=0.0)
    assert run(0.0, with_terms) == run(0.0, without)  # 真ん中は、同じ
    assert run(0.9, with_terms) < run(0.9, without)  # 端に寄ると、減点が付く


def test_training_ends_on_off_track_but_measurement_still_respawns():
    # 学習の既定は、コースアウトで終了。計測（evaluate）は、これまでどおり、スピンして再開（結果の見え方を変えない）
    import inspect

    from toio_racer.learning import train as tr

    assert inspect.signature(tr.train).parameters["train_offtrack_mode"].default == "gameover"
    assert inspect.signature(tr.train).parameters["offtrack_mode"].default == "respawn"
    assert inspect.signature(evaluate).parameters["offtrack_mode"].default == "respawn"


def test_evaluate_reports_the_new_metrics():
    res = evaluate(pure_pursuit_factory, [3], offtrack_mode="respawn")
    for k in ("mean_speed", "edge_approach_rate", "mean_edge_closeness", "inner_approach_rate", "mean_inner_closeness", "mean_action_delta"):
        assert k in res
    assert 0.0 <= res["edge_approach_rate"] <= 1.0 and 0.0 <= res["inner_approach_rate"] <= 1.0
    assert res["inner_approach_rate"] <= res["edge_approach_rate"]  # 内側の近さは、端への近さの一部
