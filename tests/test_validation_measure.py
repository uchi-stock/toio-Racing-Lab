"""検証（学習に使っていないシードのコース）の計測（#123）のテスト。学習は実行しない。"""

import pytest

from toio_racer.learning import results
from toio_racer.learning.evaluate import pure_pursuit_factory
from toio_racer.simulator.generator import TRAIN_SEEDS, VALIDATION_SEEDS, CourseConditions

COND = CourseConditions(width=(12.0, 20.0), fit_a4=True, min_radius_ratio=0.4, shape="fuji_like")


@pytest.fixture(autouse=True)
def few_episodes(monkeypatch):
    monkeypatch.setattr(results, "VALIDATION_EPISODES", 3)  # 速くする


def measure(**kw):
    return results.measure_validation(pure_pursuit_factory, action_mode="continuous", reaction="none", **kw)


def test_validation_seeds_do_not_overlap_the_training_seeds():
    assert not set(TRAIN_SEEDS) & set(VALIDATION_SEEDS)


def test_only_the_wide_validation_without_course_conditions():
    out = measure()
    assert out["episodes"] == 3 and "same" not in out
    assert set(out["wide"]) == {"completion_rate", "mean_lap_time"}
    assert 0.0 <= out["wide"]["completion_rate"] <= 1.0


@pytest.mark.parametrize("cc", ["default", None])
def test_default_or_unknown_conditions_give_no_same_validation(cc):
    assert "same" not in measure(course_conditions=cc)


def test_same_validation_uses_the_training_conditions():
    out = measure(course_conditions=COND.to_dict())
    assert set(out) == {"episodes", "wide", "same"}
    assert 0.0 <= out["same"]["completion_rate"] <= 1.0
    # 学習と同じ条件（富士風の細い道）の検証は、広い道とは、別のコースで測っている（成績が同じとは限らない）
    assert out["same"] != out["wide"] or out["wide"]["mean_lap_time"] is None


def test_course_conditions_round_trip():
    assert CourseConditions.from_dict(COND.to_dict()) == COND
    with pytest.raises(ValueError):
        CourseConditions.from_dict(CourseConditions(shape="fuji_like").to_dict())  # 広い道の富士風は、断る
