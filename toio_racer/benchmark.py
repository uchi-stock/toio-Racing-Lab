"""ベンチマークコース（固定コース）。

全てのモデルを同じ固定コースで走らせ、タイムを公平に比べる。
コースの形そのものを ``app/results/benchmark_v1.json`` に保存して固定する。
生成器を変えても、このファイルが変わらない限りコースは変わらない。
内容を変えるときは、``v2`` など新しいバージョンのファイルを作り、古い結果と混ぜない。

学習に使うコースはシード0〜9999、ベンチマークはシード20000以降（Test）から選んでおり、
学習には一度も使われない。

``python -m toio_racer.benchmark``  # 固定コースのファイルを再生成する（通常は不要）
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Callable

import numpy as np

from .environment.racing_env import RacingEnv
from .simulator.generator import generate_track
from .simulator.track import Track

VERSION = "v1"
PATH = Path(__file__).resolve().parents[1] / "app" / "results" / f"benchmark_{VERSION}.json"

# (id, 表示名, 難易度, 元になったシード)
# 難易度は「最小曲率半径 ÷ コース幅」が大きいほど易しい（Testの候補200本から分布をみて選んだ）
COURSES = [
    ("easy-1", "易しい1", "easy", 20024),
    ("easy-2", "易しい2", "easy", 20004),
    ("standard-1", "標準1", "standard", 20094),
    ("standard-2", "標準2", "standard", 20167),
    ("hard-1", "難しい1", "hard", 20160),
]


def build() -> dict:
    courses = []
    for cid, label, level, seed in COURSES:
        t = generate_track(seed)
        courses.append(
            {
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
        )
    return {"version": VERSION, "courses": courses}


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
    PATH.parent.mkdir(parents=True, exist_ok=True)
    PATH.write_text(json.dumps(build(), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {PATH}")
