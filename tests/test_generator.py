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


# 既存の型の出力が、変わらないことの固定（#357）。種0〜19の中心線（小数3桁）と幅から作ったハッシュ。
_SHAPE_COND = ["width=14-20", "size=90-120", "complexity=0.7-1.0", "fit_a4=true", "min_radius_ratio=0.4"]
_SHAPE_HASHES = {
    "mixed": "e4c9594741e86eae",
    "oval": "039770b72caef5d8",
    "s_curve": "d35a8c31092a7840",
    "hairpin": "d5b0e0c036e70eb7",
    "chicane": "fcb78c9b524da9f3",
    "fuji_like": "a245fd787c5b80f0",
    "driving_school_like": "bcd0084f2770ad55",
    "tough": "a1b0e85b30b75698",
}


def _shape_hash(shape: str) -> str:
    import hashlib

    from toio_racer.simulator.generator import CourseConditions

    cond = CourseConditions.parse([*_SHAPE_COND, f"shape={shape}"])
    h = hashlib.sha256()
    for seed in range(20):
        t = generate_track(seed, conditions=cond)
        h.update(np.round(t.points, 3).tobytes())
        h.update(str(round(t.width, 3)).encode())
    return h.hexdigest()[:16]


def test_existing_shapes_are_unchanged():
    for shape, expected in _SHAPE_HASHES.items():
        assert _shape_hash(shape) == expected, shape


def _suzuka_cond():
    from toio_racer.simulator.generator import CourseConditions

    return CourseConditions.parse([*_SHAPE_COND, "shape=suzuka_like"])


def test_suzuka_like_returns_track_and_is_deterministic():
    cond = _suzuka_cond()
    a, b = generate_track(3, conditions=cond), generate_track(3, conditions=cond)
    assert a.name == "suzuka_like 3" and a.closed
    assert np.allclose(a.points, b.points) and a.width == b.width


def test_suzuka_like_differs_by_seed():
    cond = _suzuka_cond()
    tracks = [generate_track(s, conditions=cond) for s in range(5)]
    for i in range(len(tracks)):
        for j in range(i + 1, len(tracks)):
            a, b = tracks[i], tracks[j]
            n = min(len(a.points), len(b.points))
            assert not np.allclose(a.points[:n], b.points[:n])


# --- 鈴鹿風（suzuka_like）の、合格の基準と、評価の公平さ（#358） ---
_SUZUKA_SEEDS = range(20)


def _suzuka_a3_cond():
    from toio_racer.simulator.generator import CourseConditions

    return CourseConditions.parse(
        ["width=14-20", "size=90-120", "complexity=0.7-1.0", "fit_mat=true", "min_radius_ratio=0.4", "shape=suzuka_like"]
    )


_suzuka_cache: dict = {}


def _suzuka_tracks():
    if "t" not in _suzuka_cache:
        cond = _suzuka_a3_cond()
        _suzuka_cache["t"] = [generate_track(s, conditions=cond) for s in _SUZUKA_SEEDS]
    return _suzuka_cache["t"]


def test_suzuka_like_meets_the_criteria_for_seeds_0_to_19():
    from toio_racer.mat import MAT_MARGIN, MAT_X, MAT_Y
    from toio_racer.simulator import kart_courses

    for seed, t in zip(_SUZUKA_SEEDS, _suzuka_tracks()):
        size = t.points.max(axis=0) - t.points.min(axis=0)
        assert size[0] + t.width <= (MAT_X[1] - MAT_X[0]) - 2 * MAT_MARGIN + 1e-6, seed  # A3（プレイマット）に収まる
        assert size[1] + t.width <= (MAT_Y[1] - MAT_Y[0]) - 2 * MAT_MARGIN + 1e-6, seed
        assert kart_courses.parallel_gap(t.points, t.width, crossings=1) >= kart_courses.GAP_TARGET * t.width - 1e-6, seed
        assert t.min_radius() >= 0.4 * t.width - 1e-6, seed


def test_suzuka_like_is_a_different_shape_from_the_kart_course_collection():
    """評価の公平さ: コース集の鈴鹿（最終の形）と、学習用の形は、別物（形の違いが、下限以上）。"""
    from toio_racer.simulator import generator, svg_layouts

    final = generator._suzuka_final()
    for seed, t in zip(_SUZUKA_SEEDS, _suzuka_tracks()):
        assert svg_layouts.shape_gap(t.points, final) >= generator.SUZUKA_LIKE_MIN_GAP, seed
        assert not np.allclose(t.points[:50], final[:50])


def test_suzuka_like_gap_floor_rejects_the_collection_shape_itself():
    """下限が効いている: コース集の鈴鹿そのものの形は、下限を下回る（学習用に採用されない）。"""
    from toio_racer.simulator import generator, svg_layouts

    final = generator._suzuka_final()
    assert svg_layouts.shape_gap(final, final) < generator.SUZUKA_LIKE_MIN_GAP


def _completes(track, action_mode: str) -> bool:
    from toio_racer.environment.racing_env import RacingEnv
    from toio_racer.learning.evaluate import pure_pursuit_factory

    # 制限時間は、学習・計測と同じ長さ（#563の走行制約で遅くなり、環境の既定では間に合わない種がある）
    from toio_racer import benchmark

    env = RacingEnv(tracks=[track], randomize_start=False, action_mode=action_mode, offtrack_mode="respawn",
                    time_limit_ratio=benchmark.TIME_LIMIT_RATIO)
    obs, _ = env.reset(seed=0)
    act = pure_pursuit_factory(env)
    term = trunc = False
    info: dict = {}
    while not (term or trunc):
        obs, _, term, trunc, info = env.step(act(obs))
    return bool(info["is_success"])


def test_reference_pure_pursuit_completes_suzuka_like_continuous():
    for seed, t in zip(_SUZUKA_SEEDS, _suzuka_tracks()):
        assert _completes(t, "continuous"), seed


def test_reference_pure_pursuit_completes_suzuka_like_discrete():
    # 選択式は、1コースに約3秒掛かる（20コースで約1分）ため、種0〜4だけにする
    for seed, t in list(zip(_SUZUKA_SEEDS, _suzuka_tracks()))[:5]:
        assert _completes(t, "discrete"), seed


def test_expert_preset_makes_suzuka_like_training_course():
    """最難（#359）: プリセット expert は鈴鹿風の学習用コースを作る。学習は動かさず、生成までを確かめる。"""
    from toio_racer.jobs.runner import conditions_from_track_set
    from toio_racer.simulator.generator import CourseConditions

    cond = CourseConditions.preset("expert")
    assert cond.shape == "suzuka_like"
    t = generate_track(0, conditions=cond)
    assert t.name == "suzuka_like 0" and t.closed
    assert conditions_from_track_set({"difficulty": "expert"}) == cond  # ジョブの依頼（画面の「最難」）も受け付ける
