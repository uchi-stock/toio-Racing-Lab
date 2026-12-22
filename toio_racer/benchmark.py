"""ベンチマークコース（固定コース）。

全てのモデルを同じ固定コースで走らせ、タイムを公平に比べる。
コースの形そのものを ``app/results/benchmark_<版>.json`` に保存して固定する。
生成器を変えても、このファイルが変わらない限りコースは変わらない。
内容を変えるときは、新しい版のファイルを作り、古い結果と混ぜない。

- v1: 従来の生成器のコース（最大約340ユニット角）。公式プレイマット（304×216）には載らない。比較用に残す
- v2: 公式プレイマットに収まるコース（#41）。型（楕円・ヘアピン・S字・シケイン）を混ぜている。現在の版

学習に使うコースはシード0〜9999、ベンチマークはシード20000以降（Test）から選んでおり、
学習には一度も使われない。

``python -m toio_racer.benchmark``  # 固定コースのファイルを再生成する（通常は不要）
"""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path
from typing import Callable

import numpy as np

from .environment.racing_env import RacingEnv
from .simulator.generator import CourseConditions, generate_track
from .simulator.track import Track

VERSIONS = ("v1", "v2")
VERSION = "v2"  # 現在の版
RESULTS = Path(__file__).resolve().parents[1] / "app" / "results"


def path_for(version: str) -> Path:
    return RESULTS / f"benchmark_{version}.json"


PATH = path_for(VERSION)

# (id, 表示名, 難易度, 元になったシード[, 型])
# 難易度は「最小曲率半径 ÷ コース幅」が大きいほど易しい。Testシードの候補から、分布をみて選んだ
COURSES_BY_VERSION = {
    "v1": [
        ("easy-1", "易しい1", "easy", 20024),
        ("easy-2", "易しい2", "easy", 20004),
        ("standard-1", "標準1", "standard", 20094),
        ("standard-2", "標準2", "standard", 20167),
        ("hard-1", "難しい1", "hard", 20160),
    ],
    "v2": [
        ("easy-1", "易しい1", "easy", 20178, "oval"),
        ("easy-2", "易しい2", "easy", 20074, "mixed"),
        ("standard-1", "標準1", "standard", 20033, "hairpin"),
        ("standard-2", "標準2", "standard", 20039, "s_curve"),
        ("hard-1", "難しい1", "hard", 20120, "chicane"),
    ],
}
COURSES = COURSES_BY_VERSION[VERSION]
# v2の生成条件: 公式プレイマットに収める。幅は、toio本体（約23ユニット）の約2倍
V2_CONDITIONS = CourseConditions(width=(40.0, 52.0), fit_mat=True)


def build(version: str = VERSION) -> dict:
    courses = []
    for entry in COURSES_BY_VERSION[version]:
        cid, label, level, seed = entry[:4]
        if version == "v1":
            t = generate_track(seed)
        else:
            t = generate_track(seed, conditions=replace(V2_CONDITIONS, shape=entry[4]))
        course = {
            "id": cid,
            "label": label,
            "difficulty": level,
            "source_seed": seed,
            "width": round(t.width, 2),
            "length": round(t.length, 1),
            "min_radius_ratio": round(t.min_radius() / t.width, 2),
            "closed": True,
            "centerline": [[round(float(x), 2), round(float(y), 2)] for x, y in t.points],
        }
        if version != "v1":
            course["shape"] = entry[4]
        courses.append(course)
    return {"version": version, "courses": courses}


def load(path: Path = PATH) -> list[dict]:
    """固定コースの一覧。各要素に ``track``（Track）を加えて返す。"""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    out = []
    for c in data["courses"]:
        track = Track(c["centerline"], c["width"], closed=c["closed"], track_id=c["id"], name=c["label"])
        out.append({**c, "track": track})
    return out


def run_benchmark(
    policy_factory: Callable[[RacingEnv], Callable], courses=None, action_mode: str = "continuous", reaction: str = "none",
    offtrack_mode: str = "gameover",
) -> dict:
    """全固定コースを、同じ条件（固定スタート・決定的な方策）で走らせる。

    戻り値の ``lap_times`` は完走したコースだけ秒数が入り、未完走は ``None``。
    """
    from .learning.replay import run_lap

    courses = courses or load()
    laps = {c["id"]: run_lap(policy_factory, c["track"], action_mode, reaction, offtrack_mode) for c in courses}
    times = {cid: (lap["lap_time"] if lap["completed"] else None) for cid, lap in laps.items()}
    done = [t for t in times.values() if t is not None]
    summary = {
        "completed": len(done),
        "courses": len(courses),
        "total_time": round(float(np.sum(done)), 2) if done else None,
        "lap_times": times,
    }
    return {"summary": summary, "laps": laps}


if __name__ == "__main__":
    import sys

    version = sys.argv[1] if len(sys.argv) > 1 else VERSION
    path = path_for(version)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(build(version), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {path}")
