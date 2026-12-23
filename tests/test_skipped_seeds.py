"""コースを生成できないシードは、その学習の間、使わない（#283）。学習は、使わない。"""

import pytest

from toio_racer.environment import racing_env
from toio_racer.environment.racing_env import RacingEnv
from toio_racer.simulator.generator import generate_track as real_generate


def test_a_seed_that_cannot_be_generated_is_skipped_and_recorded(monkeypatch):
    def flaky(seed, *, conditions=None, **kw):
        if seed == 1:
            raise RuntimeError("生成できない")
        return real_generate(seed, conditions=conditions, **kw)

    monkeypatch.setattr(racing_env, "generate_track", flaky)
    env = RacingEnv(seeds=[1, 2, 3], randomize_start=False)
    for i in range(30):  # 何回リセットしても、止まらない
        env.reset(seed=i)
        assert env.track is not None and env.track.track_id != "gen_1"
    assert env.skipped_seeds == [1] and 1 not in env._seeds


def test_when_no_seed_can_be_generated_it_still_raises(monkeypatch):
    def broken(seed, **kw):
        raise RuntimeError("全部、生成できない")

    monkeypatch.setattr(racing_env, "generate_track", broken)
    env = RacingEnv(seeds=[1, 2], randomize_start=False)
    with pytest.raises(RuntimeError):
        env.reset(seed=0)
    assert sorted(env.skipped_seeds) == [1, 2]
