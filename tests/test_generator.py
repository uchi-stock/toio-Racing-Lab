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
