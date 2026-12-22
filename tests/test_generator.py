import numpy as np

from toio_racer.simulator.generator import (
    MIN_RADIUS_RATIO,
    MIN_SEPARATION_RATIO,
    TEST_SEEDS,
    TRAIN_SEEDS,
    VALIDATION_SEEDS,
    generate_track,
)


def test_same_seed_same_track():
    a, b = generate_track(7), generate_track(7)
    assert np.allclose(a.points, b.points) and a.width == b.width


def test_different_seeds_differ():
    assert not np.allclose(generate_track(1).points[:50], generate_track(2).points[:50])


def test_generated_tracks_are_drivable():
    for seed in range(40):
        t = generate_track(seed)
        assert t.min_radius() >= MIN_RADIUS_RATIO * t.width
        assert t.min_separation() >= MIN_SEPARATION_RATIO * t.width


def test_splits_do_not_overlap():
    sets = [set(TRAIN_SEEDS), set(VALIDATION_SEEDS), set(TEST_SEEDS)]
    assert not (sets[0] & sets[1]) and not (sets[0] & sets[2]) and not (sets[1] & sets[2])


def test_min_radius_ratio_is_configurable_and_default_is_unchanged():
    import pytest

    from toio_racer.simulator.generator import CourseConditions

    assert CourseConditions().min_radius_ratio == MIN_RADIUS_RATIO  # 既定は、これまでと同じ（同じシードなら、同じコース）
    a = generate_track(5)
    b = generate_track(5, conditions=CourseConditions())
    assert np.allclose(a.points, b.points)
    cond = CourseConditions.parse(["width=10-18", "fit_a4=true", "min_radius_ratio=0.4"])
    assert cond.min_radius_ratio == 0.4
    with pytest.raises(ValueError):
        CourseConditions.parse(["min_radius_ratio=0.05"])  # 急すぎる下限は、拒否する
    with pytest.raises(ValueError):
        CourseConditions.parse(["min_radius_ratio=abc"])
    for seed in list(TRAIN_SEEDS)[:20]:  # 下限を下げても、走行できる道だけ作る
        t = generate_track(seed, conditions=cond)
        assert t.min_radius() >= 0.4 * t.width - 1e-6


def test_shape_any_mixes_shapes_deterministically():
    from toio_racer.simulator.generator import ANY_SHAPES, CourseConditions

    cond = CourseConditions.parse(["width=10-18", "fit_a4=true", "min_radius_ratio=0.4", "shape=any"])
    first = [generate_track(s, conditions=cond) for s in range(10_000, 10_010)]
    again = [generate_track(s, conditions=cond) for s in range(10_000, 10_010)]
    assert all(np.allclose(a.points, b.points) for a, b in zip(first, again))  # 同じシードなら、同じコース
    names = {t.name.split()[0] for t in first}
    assert len(names) >= 3  # 型が混ざる（mixed は "Generated" と名前が付く）
    assert len(ANY_SHAPES) == 5


def test_conditions_round_trip_through_dict_with_min_radius_ratio():
    from toio_racer.simulator.generator import CourseConditions

    cond = CourseConditions.parse(["width=10-18", "min_radius_ratio=0.4", "shape=any"])
    d = cond.to_dict()
    assert d["min_radius_ratio"] == 0.4 and d["shape"] == "any" and d["width"] == [10.0, 18.0]
