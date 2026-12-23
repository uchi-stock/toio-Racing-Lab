"""モデル選択欄の、メイン／アーカイブの判定（#126）のテスト。学習は実行しない。"""

import json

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
        assert kinds["ppo"] == 1 and kinds["adaptive_pure_pursuit"] <= 1, f
        assert kinds["pure_pursuit"] == 1, f  # 基準は、1種類だけ（#228）
        assert set(kinds) <= {"ppo", "pure_pursuit", "adaptive_pure_pursuit"}, f
        assert main_run_ids(runs) == {r["id"] for r in main}, f  # 印が、規則どおり
