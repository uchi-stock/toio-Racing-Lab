"""国内のカートコース集（#63）のテスト。学習は実行しない。"""

import json

import numpy as np
import pytest

from toio_racer import benchmark, mat
from toio_racer.learning.evaluate import pure_pursuit_factory
from toio_racer.simulator import kart_courses as K
from toio_racer.simulator import layouts

COURSE = K.KART_COURSES[0]


@pytest.fixture(scope="module")
def points():
    return K.build_points(COURSE)


def test_saved_collection_matches_the_definition():
    saved = json.loads(K.PATH.read_text(encoding="utf-8"))
    assert saved == json.loads(json.dumps(K.build_collection()))  # 定義を変えたら、`python -m toio_racer.simulator.kart_courses` で作り直す


def test_collection_has_official_facts_and_a_source():
    ids = [c.id for c in K.KART_COURSES]
    assert len(ids) == len(set(ids))
    for c in K.KART_COURSES:
        assert c.label.endswith("風")  # 実在のコース名は、「〇〇風」（簡略化した形）とする
        assert c.length_m > 0 and c.width_m > 0
        assert c.source_url.startswith("https://") and c.location
        assert len(c.points) >= 50 and len(set(c.points)) == len(c.points)
    suzuka = K.KART_COURSES[0]
    assert (suzuka.length_m, suzuka.width_m) == (1264, 10)  # 公式の値


def test_course_fits_a3_and_keeps_a_drivable_width(points):
    aw, ah, margin = mat.a3_fit_area()
    bb = points.max(axis=0) - points.min(axis=0)
    assert bb[0] + COURSE.width <= aw - 2 * margin + 1e-6  # 路面の端まで、印刷できる範囲に収まる
    assert bb[1] + COURSE.width <= ah - 2 * margin + 1e-6
    assert COURSE.width >= layouts.ROAD_WIDTH  # toioが通れる道幅


def test_parallel_roads_do_not_overlap(points):
    # 並走する道の中心線の間隔が、道幅より広い（固定コースの富士は、約1.13倍）
    assert K.parallel_gap(points, COURSE.width) >= 1.1 * COURSE.width


def test_course_is_a_simple_closed_loop(points):
    n = len(points)
    a, b = points, np.roll(points, -1, axis=0)

    def ccw(p, q, r):
        return (r[:, 1] - p[:, 1]) * (q[:, 0] - p[:, 0]) - (q[:, 1] - p[:, 1]) * (r[:, 0] - p[:, 0])

    for i in range(n):
        j = np.arange(i + 2, n if i > 0 else n - 1)
        if len(j) == 0:
            continue
        p, q, r, s = a[i][None], b[i][None], a[j], b[j]
        assert not ((ccw(p, r, s) * ccw(q, r, s) < 0) & (ccw(p, q, r) * ccw(p, q, s) < 0)).any()  # 自己交差しない


def test_pure_pursuit_finishes_without_leaving_the_road():
    courses = [{"id": c.id, "track": K.build_track(c), "vehicle_params": benchmark.vehicle_params_for("v7")} for c in K.KART_COURSES]
    summary = benchmark.run_benchmark(pure_pursuit_factory, courses=courses)["summary"]  # 連続値のPure Pursuit
    assert summary["completed"] == len(courses)  # 完走した
    assert summary["respawns"] == {c["id"]: 0 for c in courses}  # コースアウトも、なし


def test_collection_is_a_benchmark_version_the_app_reads():
    # コース集（k1）は、固定コース（v1〜v7）と同じ仕組みで、アプリが読む（benchmark_k1.json・index_k1.json・各結果のlaps_k1.json。#63）
    from toio_racer import benchmark

    assert K.PATH == benchmark.path_for("k1")
    loaded = benchmark.load(K.PATH)
    assert [c["id"] for c in loaded] == [c.id for c in K.KART_COURSES]
    assert loaded[0]["vehicle_params"] == benchmark.vehicle_params_for("v7")  # 旋回の限界つきの、現在の車両で計る
    index = json.loads((K.PATH.parent / "index_k1.json").read_text(encoding="utf-8"))
    assert index["benchmark_version"] == "k1" and index["runs"]
    for run in index["runs"]:
        laps = json.loads((K.PATH.parent / run["id"] / "laps_k1.json").read_text(encoding="utf-8"))
        assert set(laps["laps"]) == {"suzuka-south"} and laps["laps"]["suzuka-south"]["frames"]
        assert set(run["summary"]["lap_times"]) == {"suzuka-south"}
