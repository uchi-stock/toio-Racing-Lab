"""国内のカートコース集（#63）のテスト。学習は実行しない。"""

import json

import numpy as np
import pytest

from toio_racer import benchmark, mat
from toio_racer.learning.evaluate import pure_pursuit_factory
from toio_racer.simulator import kart_courses as K
from toio_racer.simulator import layouts

COURSES = {c.id: c for c in K.KART_COURSES}


@pytest.fixture(scope="module", params=list(COURSES))
def course(request):
    return COURSES[request.param]


@pytest.fixture(scope="module")
def points(course):
    return K.build_points(course)


def test_saved_collection_matches_the_definition():
    saved = json.loads(K.PATH.read_text(encoding="utf-8"))
    assert saved == json.loads(json.dumps(K.build_collection()))  # 定義を変えたら、`python -m toio_racer.simulator.kart_courses` で作り直す


def test_collection_has_official_facts_and_a_source():
    ids = [c.id for c in K.KART_COURSES]
    assert len(ids) == len(set(ids))
    for c in K.KART_COURSES:
        assert not c.label.endswith("風")  # コース名は「〇〇風」でなく、言い切りにする（#448）
        assert c.length_m > 0 and c.width_m > 0
        assert c.source_url.startswith("https://") and c.location
        assert len(c.points) >= 50 and len(set(c.points)) == len(c.points)
    assert (COURSES["suzuka-south"].length_m, COURSES["suzuka-south"].width_m) == (1264, 10)  # 公式の値
    assert (COURSES["suzuka-circuit"].length_m, COURSES["suzuka-circuit"].width_m) == (5807, 10)  # 公式の値（コースガイド）
    assert (COURSES["tsukuba-circuit"].length_m, COURSES["tsukuba-circuit"].width_m) == (2045, 10)  # コース2000（4輪）の全長・幅員（10〜15m）の下限
    assert (COURSES["mobility-resort-motegi"].length_m, COURSES["mobility-resort-motegi"].width_m) == (4801, 12)  # レーシングコース（フルコース）の全長・幅員（12〜15m）の下限（公式）


def test_the_first_course_keeps_its_shape():
    # 既存のコースの形は、後からコースを足しても、変わらない（形のハッシュを固定する。形を変えるときは、意図して、更新する）
    import hashlib

    pts = K.build_points(COURSES["suzuka-south"])
    assert hashlib.sha256(np.round(pts, 3).tobytes()).hexdigest()[:16] == "1b0da9e527f13687"


def test_course_fits_a3_and_keeps_a_drivable_width(course, points):
    aw, ah, margin = mat.a3_fit_area()
    bb = points.max(axis=0) - points.min(axis=0)
    assert bb[0] + course.width <= aw - 2 * margin + 1e-6  # 路面の端まで、印刷できる範囲に収まる
    assert bb[1] + course.width <= ah - 2 * margin + 1e-6
    assert course.width >= layouts.ROAD_WIDTH  # toioが通れる道幅


def test_parallel_roads_do_not_overlap(course, points):
    # 並走する道の中心線の間隔が、道幅より広い（固定コースの富士は、約1.13倍）。立体交差の交点の近くは、除く
    assert K.parallel_gap(points, course.width, course.crossings) >= 1.1 * course.width


def test_turns_are_wide_enough_for_the_car(course):
    # 曲がりの半径が、道幅の0.35倍以上（それより急だと、toioが曲がりきれない）
    track = K.build_track(course)
    assert track.min_radius() >= 0.35 * track.width


def test_course_is_a_closed_loop_with_only_the_designed_crossings(course, points):
    # 自己交差は、設計した立体交差（8の字）の数だけ。そのほかは、交差しない
    n = len(points)
    a, b = points, np.roll(points, -1, axis=0)

    def ccw(p, q, r):
        return (r[:, 1] - p[:, 1]) * (q[:, 0] - p[:, 0]) - (q[:, 1] - p[:, 1]) * (r[:, 0] - p[:, 0])

    crossings = 0
    for i in range(n):
        j = np.arange(i + 2, n if i > 0 else n - 1)
        if len(j) == 0:
            continue
        p, q, r, s = a[i][None], b[i][None], a[j], b[j]
        crossings += int(((ccw(p, r, s) * ccw(q, r, s) < 0) & (ccw(p, q, r) * ccw(p, q, s) < 0)).sum())
    assert crossings == course.crossings


def test_pure_pursuit_finishes_without_leaving_the_road():
    courses = [{"id": c.id, "track": K.build_track(c), "vehicle_params": benchmark.vehicle_params_for("v9")} for c in K.KART_COURSES]
    summary = benchmark.run_benchmark(pure_pursuit_factory, courses=courses)["summary"]  # 連続値のPure Pursuit
    assert summary["completed"] == len(courses)  # 完走した
    assert summary["respawns"] == {c["id"]: 0 for c in courses}  # コースアウトも、なし


def test_collection_is_a_benchmark_version_the_app_reads():
    # コース集（k2）は、固定コースと同じ仕組みで、アプリが読む（benchmark_k2.json・index_k2.json・各結果のlaps_k2.json。#63・#563）
    from toio_racer import benchmark

    assert K.PATH == benchmark.path_for("k2")
    loaded = benchmark.load(K.PATH)
    assert [c["id"] for c in loaded] == [c.id for c in K.KART_COURSES]
    assert loaded[0]["vehicle_params"] == benchmark.vehicle_params_for("v9")  # 走行制約つきの、現在の車両で計る
    index = json.loads((K.PATH.parent / "index_k2.json").read_text(encoding="utf-8"))
    assert index["benchmark_version"] == "k2" and index["runs"]
    for run in index["runs"]:
        if run["kind"] == "ppo":
            # PPOは、モデルのファイルが無いため未計測（モデルがある環境で計り直すと、埋まる。#563）
            assert run.get("unmeasured") and run["summary"]["lap_times"] == {}
            continue
        laps = json.loads((K.PATH.parent / run["id"] / "laps_k2.json").read_text(encoding="utf-8"))
        assert set(laps["laps"]) == set(COURSES) and all(v["frames"] for v in laps["laps"].values())
        assert set(run["summary"]["lap_times"]) == set(COURSES)
        assert run["summary"]["courses"] == len(COURSES)
