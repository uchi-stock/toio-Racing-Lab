import numpy as np
import pytest
from gymnasium.utils.env_checker import check_env

from toio_racer.controller.pure_pursuit import PurePursuit
from toio_racer.environment.observation import OBS_DIM
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.environment.reward import RewardConfig
from toio_racer.simulator.generator import VALIDATION_SEEDS, generate_track


def test_gymnasium_api():
    check_env(RacingEnv(seeds=range(5)), skip_render_check=True)


def test_observation_is_relative_and_bounded():
    env = RacingEnv(seeds=[3], randomize_start=False)
    obs, _ = env.reset(seed=0)
    assert obs.shape == (OBS_DIM,) == (13,)
    assert np.all(np.abs(obs) <= 1.0)
    assert abs(obs[0]) < 1e-3  # 中心線上のスタート


def test_stopped_car_times_out_without_reward_for_progress():
    env = RacingEnv(seeds=[3], randomize_start=False)
    env.reset(seed=0)
    for _ in range(10_000):
        _, r, term, trunc, info = env.step([0.0, 0.0])
        if term or trunc:
            break
    assert trunc and not term and not info["is_success"]


def test_driving_off_the_track_terminates_with_penalty():
    env = RacingEnv(seeds=[3], randomize_start=False)
    env.reset(seed=0)
    for _ in range(200):
        _, r, term, trunc, info = env.step([1.0, -1.0 + 2 * 0.0])  # その場旋回→進まない
        if term:
            break
    env.reset(seed=0)
    for _ in range(300):
        _, r, term, _, info = env.step([1.0, 0.4])  # 外側へ膨らむ
        if term:
            break
    assert term and info["off_track"] and r == env.reward_config.off_track_penalty


def test_pure_pursuit_completes_validation_tracks():
    ok = 0
    seeds = list(VALIDATION_SEEDS)[:10]
    for sd in seeds:
        env = RacingEnv(seeds=[sd], randomize_start=False)
        env.reset(seed=sd)
        pp = PurePursuit(env.track)
        term = trunc = False
        while not (term or trunc):
            v = env.vehicle
            _, _, term, trunc, info = env.step(pp.action(v.x, v.y, v.theta, v.speed))
        ok += info["is_success"]
    assert ok == len(seeds)


def test_finish_gives_bonus_and_lap_time():
    env = RacingEnv(tracks=[generate_track(4)], randomize_start=False,
                    reward_config=RewardConfig(finish_bonus=1000.0))
    env.reset(seed=0)
    pp = PurePursuit(env.track)
    term = trunc = False
    while not (term or trunc):
        v = env.vehicle
        _, r, term, trunc, info = env.step(pp.action(v.x, v.y, v.theta, v.speed))
    assert info["is_success"] and r > 900 and info["lap_time"] > 0


def test_reward_weights_change_reward():
    def first_reward(cfg):
        env = RacingEnv(seeds=[3], randomize_start=False, reward_config=cfg)
        env.reset(seed=0)
        return env.step([1.0, 1.0])[1]

    assert first_reward(RewardConfig(speed=0.0)) < first_reward(RewardConfig(speed=2.0))


def test_headless_render_returns_image():
    pytest.importorskip("pygame")
    env = RacingEnv(seeds=[3], render_mode="rgb_array")
    env.reset(seed=0)
    env.step([1.0, 1.0])
    img = env.render()
    assert img.shape == (640, 640, 3) and img.std() > 0
    env.close()
