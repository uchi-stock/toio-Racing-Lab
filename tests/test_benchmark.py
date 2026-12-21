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


def test_fixed_course_file_matches_the_definition():
    """生成器を変えてもコースが変わらないことを保証する（変わったらバージョンを上げる）。"""
    built = benchmark.build()
    saved = json.loads(benchmark.PATH.read_text(encoding="utf-8"))
    assert built == saved


def test_same_policy_gets_same_times():
    a = benchmark.run_benchmark(pure_pursuit_factory)["summary"]
    b = benchmark.run_benchmark(pure_pursuit_factory)["summary"]
    assert a == b and a["completed"] == a["courses"] == 5


def test_save_run_writes_files_and_replaces_same_id(tmp_path):
    e1 = save_run("r1", "基準", "pure_pursuit", pure_pursuit_factory, results_dir=tmp_path,
                  created="2026-01-01T00:00:00+00:00")
    assert (tmp_path / "r1" / "laps.json").exists()
    index = json.loads((tmp_path / "index.json").read_text(encoding="utf-8"))
    assert [r["id"] for r in index["runs"]] == ["r1"]
    assert index["runs"][0]["summary"] == e1["summary"]
    save_run("r1", "基準2", "pure_pursuit", pure_pursuit_factory, results_dir=tmp_path)
    index = json.loads((tmp_path / "index.json").read_text(encoding="utf-8"))
    assert len(index["runs"]) == 1 and index["runs"][0]["name"] == "基準2"
    laps = json.loads((tmp_path / "r1" / "laps.json").read_text(encoding="utf-8"))
    assert set(laps["laps"]) == {c[0] for c in benchmark.COURSES}
