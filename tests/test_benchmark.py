import json

import pytest

from toio_racer import benchmark
from toio_racer.learning.evaluate import pure_pursuit_factory
from toio_racer.learning.results import save_run
from toio_racer.simulator.generator import TRAIN_SEEDS


def test_current_fixed_courses_are_the_three_hand_designed_ones():
    """現在の版（v9）は、3本。オーバル・富士スピードウェイ・鈴鹿サーキット（#339・#563）。"""
    courses = benchmark.load()
    assert benchmark.VERSION == "v9"
    assert [c["id"] for c in courses] == [c[0] for c in benchmark.COURSES] == ["oval", "fuji", "suzuka-circuit"]
    assert [c["label"] for c in courses] == ["オーバル", "富士スピードウェイ", "鈴鹿サーキット"]
    assert all(c["note"] for c in courses)  # アプリの情報欄に出す説明
    assert {c["difficulty"] for c in courses} == {"easy", "standard", "hard"}


def test_v8_swaps_the_driving_school_for_the_suzuka_course_of_the_collection():
    """v8のオーバル・富士はv7と、鈴鹿はコース集（k1）と、同じ形・道幅・車両。教習所は、v7に残る（#339）。"""
    def courses(version):
        return {c["id"]: c for c in benchmark.load(benchmark.path_for(version))}

    v7, v8, k1 = courses("v7"), courses("v8"), courses("k1")
    for cid, source in (("oval", v7), ("fuji", v7), ("suzuka-circuit", k1)):
        assert v8[cid]["centerline"] == source[cid]["centerline"] and v8[cid]["width"] == source[cid]["width"], cid
        assert v8[cid]["vehicle_params"] == source[cid]["vehicle_params"] and v8[cid]["page"] == "a3", cid
    assert "driving-school" in v7 and "driving-school" not in v8


def test_v8_results_are_all_measured():
    """v8の結果は、全て計測済み（#339・#468）。PPOは、同一コースの既存計測（オーバル・富士はv7、鈴鹿はk1）で埋めた。"""
    def runs(version):
        return {r["id"]: r for r in json.loads((benchmark.RESULTS / f"index_{version}.json").read_text(encoding="utf-8"))["runs"]}

    def laps(version, rid):
        return json.loads((benchmark.RESULTS / rid / f"laps_{version}.json").read_text(encoding="utf-8"))["laps"]

    v7, v8 = runs("v7"), runs("v8")
    assert set(v7) <= set(v8)
    for rid, r in v8.items():
        assert not r.get("unmeasured"), rid
        assert set(r["summary"]["lap_times"]) == {"oval", "fuji", "suzuka-circuit"} == set(laps("v8", rid)), rid
        if r["kind"] == "ppo":  # 数値と走りは、同一コースの既存計測と一致する
            assert laps("v8", rid)["oval"] == laps("v7", rid)["oval"], rid
            assert laps("v8", rid)["fuji"] == laps("v7", rid)["fuji"], rid
            assert laps("v8", rid)["suzuka-circuit"] == laps("k1", rid)["suzuka-circuit"], rid
    assert all((benchmark.RESULTS / rid / "laps_v7.json").exists() for rid in v7)


def test_v7_has_the_same_courses_as_v6_but_the_vehicle_has_a_turn_limit():
    """v7は、v6と同じ形・大きさ・道幅。違うのは、車の旋回の限界だけ（#184）。v3〜v6は、旋回の限界なしで計測した。"""
    from toio_racer.simulator.vehicle import DEFAULT_MAX_LATERAL_ACCEL

    v6 = {c["id"]: c for c in benchmark.load(benchmark.path_for("v6"))}
    v7 = {c["id"]: c for c in benchmark.load(benchmark.path_for("v7"))}
    assert list(v6) == list(v7)
    for cid in v6:
        assert v6[cid]["centerline"] == v7[cid]["centerline"] and v6[cid]["width"] == v7[cid]["width"], cid
        assert v6[cid]["vehicle_params"].max_lateral_accel == 0.0  # v6は、制限なし
        assert v7[cid]["vehicle_params"].max_lateral_accel == DEFAULT_MAX_LATERAL_ACCEL
    for v in ("v1", "v2", "v3", "v4", "v5"):
        assert benchmark.vehicle_params_for(v).max_lateral_accel == 0.0, v
    data = json.loads(benchmark.path_for("v7").read_text(encoding="utf-8"))
    assert data["vehicle"]["max_lateral_accel"] == DEFAULT_MAX_LATERAL_ACCEL  # アプリが、旋回の限界を知るため
    assert "max_lateral_accel" not in json.loads(benchmark.path_for("v6").read_text(encoding="utf-8"))["vehicle"]


@pytest.mark.parametrize("version", ["v4", "v5"])
def test_hand_designed_courses_fit_a4(version):
    from toio_racer import mat

    area_w, area_h, margin = mat.a4_fit_area()
    for c in benchmark.load(benchmark.path_for(version)):
        t = c["track"]
        size = t.points.max(0) - t.points.min(0) + t.width
        assert size[0] <= area_w - 2 * margin + 0.5 and size[1] <= area_h - 2 * margin + 0.5, (version, c["id"])
        assert t.min_separation() >= 1.05 * t.width  # 離れた区間どうしの道が、重ならない


def test_v4_roads_are_wider_than_toio_and_v5_svg_courses_are_narrower():
    """v4は、toio本体より広い道。v5の富士・教習所は、A4に収めるため、本体より狭い（位置情報は車の中心で見る）。"""
    from toio_racer import mat

    body = mat.CUBE_BODY_MM
    assert all(c["track"].width * mat.MM_PER_UNIT >= body for c in benchmark.load(benchmark.path_for("v4")))
    widths = {c["id"]: c["track"].width * mat.MM_PER_UNIT for c in benchmark.load(benchmark.path_for("v5"))}
    assert widths["oval"] >= body and widths["fuji"] < body and widths["driving-school"] < body


def test_v6_courses_are_the_v5_shapes_scaled_up_to_fit_a3():
    """v6は、v5と同じ3本の形を、A3に収まる最大の大きさにした（#256）。道幅も、A4版の約1.44倍。"""
    from toio_racer import mat

    v5 = {c["id"]: c for c in benchmark.load(benchmark.path_for("v5"))}
    v6 = {c["id"]: c for c in benchmark.load(benchmark.path_for("v6"))}
    assert list(v5) == list(v6) == ["oval", "fuji", "driving-school"]
    area_w, area_h, margin = mat.a3_fit_area()
    for cid, c in v6.items():
        t = c["track"]
        size = t.points.max(0) - t.points.min(0) + t.width
        assert size[0] <= area_w - 2 * margin + 0.5 and size[1] <= area_h - 2 * margin + 0.5, cid
        assert max(size[0] / (area_w - 2 * margin), size[1] / (area_h - 2 * margin)) > 0.9, f"{cid}: 用紙を使い切っていない"
        assert t.min_separation() >= 1.05 * t.width  # 離れた区間どうしの道が、重ならない
        assert c["page"] == "a3" and c["shape"] == v5[cid]["shape"]
        assert t.width / v5[cid]["track"].width == pytest.approx(mat.A3_SCALE, rel=0.02)  # 道幅は、A4版の約1.44倍
        assert c["min_radius_ratio"] == pytest.approx(v5[cid]["min_radius_ratio"], abs=0.12)  # 曲がり具合（道幅比）は、ほぼ同じ


def test_a3_scale_is_the_page_ratio_and_a4_stays_the_same():
    from toio_racer import mat

    assert mat.page_scale("a4") == 1.0
    assert mat.A3_SCALE == pytest.approx(1.44, abs=0.02)
    assert mat.page_fit_area("a3")[0] == pytest.approx(mat.A3_PRINT_MM[0] / mat.MM_PER_UNIT)
    with pytest.raises(ValueError):
        mat.page_fit_area("a5")


def test_v3_courses_are_five_random_ones_not_in_training_seeds():
    courses = benchmark.load(benchmark.path_for("v3"))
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

    courses = benchmark.load(benchmark.path_for("v2"))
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
    assert a == b and a["completed"] == a["courses"] == 3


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


def test_v9_same_courses_as_v8_but_vehicle_has_steering_slowdown():
    """v9は、v8と同じ形・大きさ・道幅。違うのは、走行制約（#563）だけ。k2も同じ車両で測る。"""
    v8 = {c["id"]: c for c in benchmark.load(benchmark.path_for("v8"))}
    v9 = {c["id"]: c for c in benchmark.load(benchmark.path_for("v9"))}
    assert list(v8) == list(v9)
    for cid in v8:
        assert v9[cid]["centerline"] == v8[cid]["centerline"] and v9[cid]["width"] == v8[cid]["width"], cid
        assert v8[cid]["vehicle_params"].steering_min_speed_ratio == 1.0  # v8は、走行制約なし
        assert v9[cid]["vehicle_params"].steering_min_speed_ratio == 0.2
    assert benchmark.vehicle_params_for("k1").steering_min_speed_ratio == 1.0
    assert benchmark.vehicle_params_for("k2").steering_min_speed_ratio == 0.2
    data = json.loads(benchmark.path_for("v9").read_text(encoding="utf-8"))
    assert data["vehicle"]["steering_min_speed_ratio"] == 0.2  # アプリが、走行制約を知るため
    assert "steering_min_speed_ratio" not in json.loads(benchmark.path_for("v8").read_text(encoding="utf-8"))["vehicle"]


# 条件（コース・車両・操作・反応・コースアウトの扱い）を変えたら、同じ変更の中で
# 全結果を計算し直し、現在の版に未計測を残さない（#602）。
# モデルのファイル（model.zip）が無く計測できない下の17件は、現在の版（v9・k2）から除いた（#633）。
# 旧い版の記録は、そのまま残す。
REMOVED_FROM_CURRENT = frozenset({
    "20261222-ppo-200k",
    "20261222-ppo-discrete-200k",
    "20261222-ppo-discrete13-narrow-200k",
    "20261222-ppo-discrete13-respawn-200k",
    "20261222-ppo-discrete13-timecost-200k",
    "20261222-ppo-discrete13-timecost01-200k",
    "20261222-ppo-discrete13-narrow10-18-200k",
    "20261222-ppo-discrete13-tight-200k",
    "20261222-ppo-discrete13-resume-sharp-200k",
    "20261222-ppo-discrete13-idleturn-200k",
    "20261222-ppo-discrete13-fujilike-200k",
    "20261222-ppo-discrete13-fujilike2-200k",
    "20261222-ppo-discrete13-fujilike3-200k",
    "20261222-ppo-discrete13-fujilike4-progress2-200k",
    "20261222-ppo-discrete13-fujilike5-speed03-100k",
    "20261223-ppo-lookahead-speed-200k",
    "20261223-ppo-lookahead-speed-residual-200k",
})


def _index_runs(version):
    return {r["id"]: r for r in json.loads((benchmark.RESULTS / f"index_{version}.json").read_text(encoding="utf-8"))["runs"]}


def _lap_courses(version, run_id):
    return set(json.loads((benchmark.RESULTS / run_id / f"laps_{version}.json").read_text(encoding="utf-8"))["laps"])


def test_v9_and_k2_results_remeasured_with_steering_slowdown():
    """現在の版（v9・k2）は、走行制約で測り直した結果だけを出す（#563・#602・#633）。

    未計測は、1件も許さない。条件を変えたら、同じ変更の中で全結果を計算し直すこと。
    """
    for version, course_ids in (("v9", {"oval", "fuji", "suzuka-circuit"}),
                                ("k2", {"suzuka-south", "suzuka-circuit", "tsukuba-circuit", "mobility-resort-motegi"})):
        runs = _index_runs(version)
        assert not [rid for rid, r in runs.items() if r.get("unmeasured")], version
        assert not REMOVED_FROM_CURRENT & set(runs), version
        assert sum(r["kind"] != "ppo" for r in runs.values()) == 5, version  # 基準などのPure Pursuit
        for rid, r in runs.items():
            assert set(r["summary"]["lap_times"]) == course_ids, (version, rid)
            assert _lap_courses(version, rid) == course_ids, (version, rid)


@pytest.mark.parametrize("version, course_ids", [
    ("v7", {"oval", "fuji", "driving-school"}),
    ("v8", {"oval", "fuji", "suzuka-circuit"}),
    ("k1", {"suzuka-south", "suzuka-circuit"}),  # k1のAIは、後から足した筑波サーキットを計測していない
])
def test_old_versions_keep_the_ai_removed_from_the_current_one(version, course_ids):
    """現在の版から除いた17件は、旧い版に、計測済みのまま、走行データと一緒に残る（#633）。"""
    runs = _index_runs(version)
    assert {rid for rid, r in runs.items() if r["kind"] == "ppo"} == REMOVED_FROM_CURRENT
    for rid in REMOVED_FROM_CURRENT:
        assert not runs[rid].get("unmeasured"), rid
        assert set(runs[rid]["summary"]["lap_times"]) == course_ids, rid
        assert course_ids <= _lap_courses(version, rid), rid
