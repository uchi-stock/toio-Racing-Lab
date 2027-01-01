"""モデル選択欄の、メイン／アーカイブの判定（#126）のテスト。学習は実行しない。"""

import json

import pytest

from toio_racer.learning import results
from toio_racer.learning.results import main_run_ids, mark_archived


def run(id, kind="ppo", completed=0, total=None, mode=None, created="2026-12-22T00:00:00"):
    r = {"id": id, "kind": kind, "created": created, "summary": {"completed": completed, "total_time": total}}
    if mode:
        r["action_mode"] = mode
    return r


RUNS = [
    run("pp", "pure_pursuit", 3, 10.5),
    run("pp-d", "pure_pursuit", 3, 18.3, "discrete"),
    run("ppo-a", completed=1, total=2.0),
    run("ppo-b", completed=2, total=39.4, mode="discrete"),
    run("ppo-c", completed=2, total=23.7, mode="discrete"),
    run("ppo-none", completed=0, total=None, mode="discrete"),
]


def test_main_is_the_best_ppo_and_the_baseline_of_the_same_action_mode():
    # 完走数が多い順、同じなら合計タイムが短い順。基準は、そのPPOと同じ操作方式（選択式）のもの
    assert main_run_ids(RUNS) == {"ppo-c", "pp-d"}


def test_a_continuous_best_ppo_takes_the_continuous_baseline():
    runs = [run("pp", "pure_pursuit", 3, 10.5), run("pp-d", "pure_pursuit", 3, 18.3, "discrete"), run("ppo", completed=3, total=9.0)]
    assert main_run_ids(runs) == {"ppo", "pp"}


def test_only_one_baseline_is_main_even_with_an_adaptive_run():
    # 先読み調整（連続）がいても、基準は、PPOと同じ操作方式の1つだけ（#228）
    runs = RUNS + [run("adaptive", "adaptive_pure_pursuit", 3, 9.0, "continuous")]
    keep = main_run_ids(runs)
    assert keep == {"ppo-c", "pp-d", "adaptive"}
    assert "pp" not in keep  # 連続の基準は、メインに出さない


def test_without_a_finished_ppo_only_the_first_run_is_main():
    runs = [run("pp", "pure_pursuit", 3, 10.5), run("ppo", completed=0, total=None)]
    assert main_run_ids(runs) == {"pp"}
    assert main_run_ids([]) == set()


def test_unmeasured_runs_are_never_main():
    # 未計測（#339）は、再生できないため、メインにしない。AIが全て未計測なら、基準と先読み調整だけ（基準は1種類）
    runs = [{**run("ppo"), "unmeasured": True}, run("pp-d", "pure_pursuit", 3, 18.3, "discrete"), run("pp", "pure_pursuit", 3, 10.5),
            run("ad", "adaptive_pure_pursuit", 3, 9.0)]
    assert main_run_ids(runs) == {"pp", "ad"}
    assert main_run_ids(runs[:1]) == set()


def test_rebuild_registers_runs_without_a_model_as_unmeasured_and_keeps_measured_ones(tmp_path, monkeypatch):
    """モデルの無いPPOは、「未計測」で登録する。設定・検証は残る。計測済みの結果は、モデルが無くても、消さない（#339）。"""
    ppo = {**run("ppo", completed=3, total=9.0), "validation": {"episodes": 20}, "archived": True}
    for r in (run("pp", "pure_pursuit", 3, 10.5), ppo):
        results._register(tmp_path, "v7", dict(r))
    (tmp_path / "pp").mkdir()

    def rebuilt():
        results.rebuild("v8", "v7", tmp_path, revalidate=False, allow_missing_models=True)
        return {r["id"]: r for r in json.loads((tmp_path / "index_v8.json").read_text(encoding="utf-8"))["runs"]}

    monkeypatch.setattr(results, "measure_validation", lambda *a, **k: {"episodes": 0})
    got = rebuilt()
    assert got["ppo"]["unmeasured"] is True and got["ppo"]["validation"] == {"episodes": 20}
    assert got["ppo"]["summary"] == {"completed": 0, "courses": 3, "total_time": None, "lap_times": {}, "respawns": {}}
    assert "unmeasured" not in got["pp"] and got["pp"]["summary"]["completed"] == 3
    measured = run("ppo", completed=3, total=8.0)
    results._register(tmp_path, "v8", dict(measured))
    # 計測済みのタイムは残る。コース数だけ、今の版（v8は3コース）に合わせる（増えた分は未計測。#80）
    assert rebuilt()["ppo"]["summary"] == {**measured["summary"], "courses": 3}
    with pytest.raises(FileNotFoundError):  # 指定しなければ、今までどおり、止まる
        results.rebuild("v8", "v7", tmp_path, revalidate=False)


def test_mark_archived_flags_only_the_others_and_never_drops_data():
    runs = mark_archived([dict(r) for r in RUNS])
    assert len(runs) == len(RUNS)
    assert {r["id"] for r in runs if not r.get("archived")} == {"ppo-c", "pp-d"}
    assert all(r["archived"] is True for r in runs if r["id"] in {"pp", "ppo-a", "ppo-b", "ppo-none"})


def test_a_better_new_result_swaps_the_main_and_archives_the_old_one(tmp_path):
    # 登録のたびに、メインが決め直される（新しく、より走れるモデルが出たら、入れ替わる）
    for r in RUNS:
        results._register(tmp_path, "vX", dict(r))
    results._register(tmp_path, "vX", run("ppo-new", completed=3, total=30.0, mode="discrete", created="2026-12-23T00:00:00"))
    index = json.loads((tmp_path / "index_vX.json").read_text(encoding="utf-8"))
    flags = {r["id"]: bool(r.get("archived")) for r in index["runs"]}
    assert flags["ppo-new"] is False and flags["pp-d"] is False
    assert flags["ppo-c"] is True  # 前のメインは、アーカイブへ


def test_the_published_results_keep_the_best_of_each_kind_and_their_baselines_in_main():
    """メインは、最良のPPO1つと、（あれば）最良の先読み調整1つ（第三の種別。#171）、基準1つ（PPOと同じ操作方式）。"""
    import glob
    from collections import Counter

    for f in glob.glob("app/results/index_v*.json"):
        runs = json.load(open(f, encoding="utf-8"))["runs"]
        main = [r for r in runs if not r.get("archived")]
        kinds = Counter(r["kind"] for r in main)
        measured_ppo = any(r["kind"] == "ppo" and not r.get("unmeasured") for r in runs)  # 未計測だけの版では、PPOはメインにしない（#339）
        assert kinds["ppo"] == (1 if measured_ppo else 0) and kinds["adaptive_pure_pursuit"] <= 1, f
        assert kinds["pure_pursuit"] == 1, f  # 基準は、1種類だけ（#228）
        assert set(kinds) <= {"ppo", "pure_pursuit", "adaptive_pure_pursuit"}, f
        assert main_run_ids(runs) == {r["id"] for r in main}, f  # 印が、規則どおり


def test_drop_unmeasured_removes_only_from_that_version_and_keeps_the_run_data(tmp_path, capsys, monkeypatch):
    """モデルが無く未計測の結果は、指定した版の一覧からだけ除く。他の版と、結果のフォルダは、残す（#633）。"""
    measured = run("pp", "pure_pursuit", 3, 10.5)
    unmeasured = {**run("ppo"), "unmeasured": True}
    for version, entries in (("vOld", [measured, run("ppo", completed=3, total=9.0)]), ("vNow", [measured, unmeasured])):
        for r in entries:
            results._register(tmp_path, version, dict(r))
    (tmp_path / "ppo").mkdir()
    (tmp_path / "ppo" / "laps_vOld.json").write_text("{}", encoding="utf-8")
    old = (tmp_path / "index_vOld.json").read_bytes()

    assert results.drop_unmeasured("vNow", tmp_path) == ["ppo"]
    now = json.loads((tmp_path / "index_vNow.json").read_text(encoding="utf-8"))["runs"]
    assert [r["id"] for r in now] == ["pp"] and not now[0].get("archived")
    assert (tmp_path / "index_vOld.json").read_bytes() == old
    assert (tmp_path / "ppo" / "laps_vOld.json").exists()
    assert results.drop_unmeasured("vNow", tmp_path) == []  # 除いた後は、何もしない

    called = []
    monkeypatch.setattr(results, "drop_unmeasured", lambda version: called.append(version) or ["ppo"])
    results.main(["--drop-unmeasured", "v9,k2"])
    assert called == ["v9", "k2"] and capsys.readouterr().out == "v9 ppo\nk2 ppo\n"


def test_fill_unmeasured_uses_identical_course_measurements(tmp_path):
    """未計測の結果は、同一コース・同一条件の既存計測で埋める。条件が合わなければ止まる（#468）。"""
    vehicle = {"wheel_base": 1.0}
    def bench(version, courses):
        (tmp_path / f"benchmark_{version}.json").write_text(json.dumps(
            {"version": version, "vehicle": vehicle,
             "courses": [{"id": cid, "centerline": [[0, 0], [1, 1]], "width": 10.0} for cid in courses]}), encoding="utf-8")
    bench("v8", ["oval", "suzuka-circuit"])
    bench("v7", ["oval"])
    bench("k1", ["suzuka-circuit"])
    lap = lambda t: {"completed": t is not None, "lap_time": t, "respawns": 1, "frames": [[0, 0, 0]]}
    for version, cid, t in (("v7", "oval", 3.0), ("k1", "suzuka-circuit", None)):
        entry = {**run("ppo", completed=1, total=t), "offtrack": "respawn",
                 "summary": {"completed": 1 if t else 0, "courses": 1, "total_time": t,
                             "lap_times": {cid: t}, "respawns": {cid: 1}}}
        results._register(tmp_path, version, entry)
        (tmp_path / "ppo").mkdir(exist_ok=True)
        (tmp_path / "ppo" / f"laps_{version}.json").write_text(
            json.dumps({"dt": 0.05, "laps": {cid: lap(t)}}), encoding="utf-8")
    unmeasured = {**run("ppo"), "offtrack": "respawn", "unmeasured": True,
                  "summary": {"completed": 0, "courses": 2, "total_time": None, "lap_times": {}, "respawns": {}}}
    results._register(tmp_path, "v8", dict(unmeasured))

    filled = results.fill_unmeasured("v8", ["v7", "k1"], tmp_path)
    assert [e["id"] for e in filled] == ["ppo"] and not filled[0].get("unmeasured")
    assert filled[0]["summary"] == {"completed": 1, "courses": 2, "total_time": 3.0,
                                    "lap_times": {"oval": 3.0, "suzuka-circuit": None},
                                    "respawns": {"oval": 1, "suzuka-circuit": 1}}
    assert set(json.loads((tmp_path / "ppo" / "laps_v8.json").read_text(encoding="utf-8"))["laps"]) == {"oval", "suzuka-circuit"}
    assert results.fill_unmeasured("v8", ["v7", "k1"], tmp_path) == []  # 埋まった後は、何もしない

    results._register(tmp_path, "v8", dict(unmeasured))
    with pytest.raises(ValueError):  # 同一コースの計測が無い版からは、埋められない
        results.fill_unmeasured("v8", ["v7"], tmp_path)

