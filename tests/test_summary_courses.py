"""集計（完走数・合計）に入れないコース（#632）。v9はオーバルを走らせて残すが、合計には入れない。"""

import json

import pytest

from toio_racer import benchmark
from toio_racer.learning import results


def test_summarize_excludes_oval_only_from_the_counts_of_v9():
    times = {"oval": 5.0, "fuji": 7.9, "suzuka-circuit": None}
    respawns = {"oval": 0, "fuji": 0, "suzuka-circuit": 3}
    s = benchmark.summarize(times, respawns, "v9")
    assert (s["completed"], s["courses"], s["total_time"]) == (1, 2, 7.9)
    assert s["lap_times"] == times and s["respawns"] == respawns  # タイムは、消さない
    old = benchmark.summarize(times, respawns, "v8")
    assert (old["completed"], old["courses"], old["total_time"]) == (2, 3, 12.9)


def test_fixed_courses_after_v9_do_not_include_oval():
    """v10以降は、測り直しの対象から、オーバルをはじめから外す（#632・#627）。"""
    for version in benchmark.VERSIONS[benchmark.VERSIONS.index("v9") + 1:]:
        assert "oval" not in [c[0] for c in benchmark.COURSES_BY_VERSION[version]], version


@pytest.mark.parametrize("version", ["v9", "k2"])
def test_current_index_totals_match_the_saved_lap_times_without_oval(version):
    runs = json.loads((benchmark.RESULTS / f"index_{version}.json").read_text(encoding="utf-8"))["runs"]
    for r in runs:
        s = r["summary"]
        counted = {cid: t for cid, t in s["lap_times"].items() if cid != "oval"}
        done = [t for t in counted.values() if t is not None]
        assert s["completed"] == len(done), r["id"]
        assert s["total_time"] == (round(sum(done), 2) if done else None), r["id"]
        if version == "v9" and s["lap_times"]:
            assert "oval" in s["lap_times"], r["id"]
            laps = json.loads((benchmark.RESULTS / r["id"] / "laps_v9.json").read_text(encoding="utf-8"))["laps"]
            assert "oval" in laps, r["id"]  # 走行データは、残す


def test_resummarize_recounts_without_running_again(tmp_path, monkeypatch, capsys):
    run = {"id": "pp", "name": "基準", "kind": "pure_pursuit", "created": "2026-01-01T00:00:00+00:00",
           "summary": {"completed": 3, "courses": 3, "total_time": 24.95,
                       "lap_times": {"oval": 5.35, "fuji": 7.9, "suzuka-circuit": 11.7},
                       "respawns": {"oval": 0, "fuji": 0, "suzuka-circuit": 0}}}
    unmeasured = {"id": "ai", "name": "AI", "kind": "ppo", "created": "2026-01-02T00:00:00+00:00", "unmeasured": True,
                  "summary": {"completed": 0, "courses": 3, "total_time": None, "lap_times": {}, "respawns": {}}}
    path = tmp_path / "index_v9.json"
    path.write_text(json.dumps({"benchmark_version": "v9", "runs": [run, unmeasured]}), encoding="utf-8")
    monkeypatch.setattr(results, "RESULTS_DIR", tmp_path)
    monkeypatch.setattr(results.resummarize, "__defaults__", (tmp_path,))

    results.main(["--resummarize", "v9"])

    got = {r["id"]: r["summary"] for r in json.loads(path.read_text(encoding="utf-8"))["runs"]}
    assert got["pp"] == {**run["summary"], "completed": 2, "courses": 2, "total_time": 19.6}
    assert got["ai"] == {**unmeasured["summary"], "courses": 2}
    assert "pp" in capsys.readouterr().out
