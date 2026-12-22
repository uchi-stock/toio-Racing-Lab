import json

import pytest

from toio_racer import benchmark
from toio_racer.learning.evaluate import pure_pursuit_factory
from toio_racer.learning.results import save_run
from toio_racer.simulator.generator import TRAIN_SEEDS


def test_fixed_courses_are_five_and_not_in_training_seeds():
    courses = benchmark.load()
    assert [c["id"] for c in courses] == [c[0] for c in benchmark.COURSES]
    assert len(courses) == 5
    assert {c["difficulty"] for c in courses} == {"easy", "standard", "hard"}
    assert all(c["source_seed"] not in TRAIN_SEEDS for c in courses)


@pytest.mark.parametrize("version", benchmark.VERSIONS)
def test_fixed_course_file_matches_the_definition(version):
    """生成器を変えてもコースが変わらないことを保証する（変わったらバージョンを上げる）。v1も不変。"""
    built = benchmark.build(version)
    saved = json.loads(benchmark.path_for(version).read_text(encoding="utf-8"))
    assert built == saved


def test_v2_courses_fit_the_official_mat_and_have_variety():
    from toio_racer import mat

    courses = benchmark.load()
    assert {c["shape"] for c in courses} == {"oval", "mixed", "hairpin", "s_curve", "chicane"}
    for c in courses:
        p, hw = c["track"].points, c["track"].half_width
        lo, hi = p.min(0) - hw, p.max(0) + hw
        assert lo[0] >= mat.MAT_X[0] + mat.MAT_MARGIN - 1e-6 and hi[0] <= mat.MAT_X[1] - mat.MAT_MARGIN + 1e-6
        assert lo[1] >= mat.MAT_Y[0] + mat.MAT_MARGIN - 1e-6 and hi[1] <= mat.MAT_Y[1] - mat.MAT_MARGIN + 1e-6
    # v1（従来のコース）は、マットに載らない
    v1 = benchmark.load(benchmark.path_for("v1"))
    assert any((c["track"].points.max(0) - c["track"].points.min(0)).max() > 216 for c in v1)
    ratios = [c["min_radius_ratio"] for c in courses]
    assert ratios == sorted(ratios, reverse=True)  # 易しい順（曲がりがゆるい順）


def test_same_policy_gets_same_times():
    a = benchmark.run_benchmark(pure_pursuit_factory)["summary"]
    b = benchmark.run_benchmark(pure_pursuit_factory)["summary"]
    assert a == b and a["completed"] == a["courses"] == 5


def test_save_run_writes_files_and_replaces_same_id(tmp_path):
    e1 = save_run("r1", "基準", "pure_pursuit", pure_pursuit_factory, results_dir=tmp_path,
                  created="2026-01-01T00:00:00+00:00")
    assert (tmp_path / "r1" / f"laps_{benchmark.VERSION}.json").exists()
    index = json.loads((tmp_path / f"index_{benchmark.VERSION}.json").read_text(encoding="utf-8"))
    assert [r["id"] for r in index["runs"]] == ["r1"]
    assert index["runs"][0]["summary"] == e1["summary"]
    save_run("r1", "基準2", "pure_pursuit", pure_pursuit_factory, results_dir=tmp_path)
    index = json.loads((tmp_path / f"index_{benchmark.VERSION}.json").read_text(encoding="utf-8"))
    assert len(index["runs"]) == 1 and index["runs"][0]["name"] == "基準2"
    laps = json.loads((tmp_path / "r1" / f"laps_{benchmark.VERSION}.json").read_text(encoding="utf-8"))
    assert set(laps["laps"]) == {c[0] for c in benchmark.COURSES}
