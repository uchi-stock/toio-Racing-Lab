"""ベンチマークコース（固定コース）。

全てのモデルを同じ固定コースで走らせ、タイムを公平に比べる。
コースの形そのものを ``app/results/benchmark_<版>.json`` に保存して固定する。
生成器を変えても、このファイルが変わらない限りコースは変わらない。
内容を変えるときは、新しい版のファイルを作り、古い結果と混ぜない。

- v1: 従来の生成器のコース（最大約340ユニット角）。公式プレイマット（304×216）には載らない。比較用に残す
- v2: 公式プレイマットに収まるコース（#41）。型（楕円・ヘアピン・S字・シケイン）を混ぜている
- v3: A4（横）1枚に、実寸で印刷できるコース（#47）。道幅は toio 本体の約1.3〜1.6倍。車両も実寸（車輪間隔26.6mm、最高速度350mm/秒）。
  v1・v2 は、旧い仮置きの車両（``LEGACY_PARAMS``）で計測した。結果を混ぜない
- v4: 手で設計した3本（#62）。オーバル・富士スピードウェイ（カートコース風）・教習所。A4横1枚に実寸で収まる。車両はv3と同じ。
  形は ``simulator/layouts.py``。v3のランダム生成の5本とは、別の結果として扱う
- v5: 富士スピードウェイと教習所を、利用者が提供したSVGの形から作り直した（#65）。オーバルは、v4と同じ。
  道幅は、富士が16・教習所が14ユニット（約22・19mm）と、v4（26）より狭い。選択式の前進は、1回20ユニットまで（#66）
- v6: v5と同じ3本の形を、A3横（公式プレイマットと同じ用紙）に収まる最大の大きさにした（#256）。
  道幅も、A4版の約1.44倍（オーバル約52mm・富士約32mm・教習所約28mm）。車両は、v5と同じ実寸（相対的に、コースが広くなる）。
  印刷は、A3横1枚（``print/v6/<コース>-a3.pdf``。公式プレイマットの座標どおり。印刷サービスに入稿する）
- v7: v6と同じ3本のコース（形・大きさ・道幅）で、車両に旋回の限界（横方向の加速度の上限。#184）を入れた。
  速いまま急カーブに入ると、曲がりきれず、外へ膨らむ。v3〜v6は、旋回の限界が無い車両（``UNLIMITED_TURN_PARAMS``）で計測した。結果を混ぜない。
  コースは、v6と同じなので、印刷（``print/v6/``）は、そのまま使える
- v8: v7の教習所を、鈴鹿サーキット（コース集k1と同じ形。``simulator/kart_courses.py``）に入れ替えた（#339）。
  オーバル・富士は、v7と同じ形・大きさ・道幅。車両も、v7と同じ。教習所は、v7に残る
- v9: v8と同じ3本のコース（形・大きさ・道幅）で、車両に走行制約（#563）を入れた。現在の版。
  直進が最も速く、ハンドルを切るほど遅くなり、最も急なハンドルでは速度が今の1/5になる。
  コースアウト時のスピンは、従来どおり。コース集も、同じ制約で k2 として測り直す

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
from .mat import CUBE_BODY_MM, mm_to_units
from .simulator.generator import CourseConditions, generate_track
from .simulator.layouts import layout_track
from .simulator.track import Track
from .simulator.vehicle import LEGACY_PARAMS, NO_STEERING_SLOWDOWN_PARAMS, UNLIMITED_TURN_PARAMS, VehicleParams

VERSIONS = ("v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9")
VERSION = "v9"  # 現在の版
# アプリに載る結果（計測・再生）の条件（#82）。学習（訓練）は、これと別で、今までどおり（ゲームオーバー・制限時間は既定）
OFFTRACK_MODE = "respawn"  # コースアウトしたら、その場で1回転して再開する
TIME_LIMIT_RATIO = 0.1 / 2.25  # 最高速度の約4.4%の平均速度で走れば間に合う長さ（#112で10%の1.5倍、#129でさらに1.5倍＝10%の2.25倍の長さ。環境の既定の25%の、約5.6倍）
# 版ごとの、集計（完走数・コース数・合計タイム）に入れないコース（#632）。走行の計測と、走行データは、残す。
# v10以降の固定コースには、はじめからオーバルを入れない（測り直しの対象にしない。#627）
SUMMARY_EXCLUDED = {"v9": ("oval",)}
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
    "v3": [
        ("easy-1", "易しい1", "easy", 20967, "oval"),
        ("easy-2", "易しい2", "easy", 20231, "mixed"),
        ("standard-1", "標準1", "standard", 20655, "hairpin"),
        ("standard-2", "標準2", "standard", 20108, "s_curve"),
        ("hard-1", "難しい1", "hard", 20982, "chicane"),
    ],
    "v5": [
        ("oval", "オーバル", "easy", None, "oval"),
        ("fuji", "富士スピードウェイ", "standard", None, "fuji_svg"),
        ("driving-school", "教習所", "hard", None, "driving_school_svg"),
    ],
    # (id, 表示名, 難易度, 元のシード（手で設計したので無し）, 形の名前)
    # v5と同じ3本の形を、A3に収まる最大の大きさにした（#256）
    "v6": [
        ("oval", "オーバル", "easy", None, "oval"),
        ("fuji", "富士スピードウェイ", "standard", None, "fuji_svg"),
        ("driving-school", "教習所", "hard", None, "driving_school_svg"),
    ],
    # v6と同じ3本。旋回の限界のある車両で、計り直す（#184）
    "v7": [
        ("oval", "オーバル", "easy", None, "oval"),
        ("fuji", "富士スピードウェイ", "standard", None, "fuji_svg"),
        ("driving-school", "教習所", "hard", None, "driving_school_svg"),
    ],
    # v7の教習所を、鈴鹿サーキットに入れ替えた（#339）。鈴鹿は、コース集（k1）の同じidのコースから作る
    "v8": [
        ("oval", "オーバル", "easy", None, "oval"),
        ("fuji", "富士スピードウェイ", "standard", None, "fuji_svg"),
        ("suzuka-circuit", "鈴鹿サーキット", "hard", None, "suzuka-circuit"),
    ],
    # v8と同じ3本。走行制約（#563）のある車両で、測り直す
    "v9": [
        ("oval", "オーバル", "easy", None, "oval"),
        ("fuji", "富士スピードウェイ", "standard", None, "fuji_svg"),
        ("suzuka-circuit", "鈴鹿サーキット", "hard", None, "suzuka-circuit"),
    ],
    "v4": [
        ("oval", "オーバル", "easy", None, "oval"),
        ("fuji", "富士スピードウェイ", "standard", None, "fuji"),
        ("driving-school", "教習所", "hard", None, "driving_school"),
    ],
}
COURSES = COURSES_BY_VERSION[VERSION]
# v2の生成条件: 公式プレイマットに収める。幅は、toio本体（約23ユニット）の約2倍
V2_CONDITIONS = CourseConditions(width=(40.0, 52.0), fit_mat=True)
# v3の生成条件: A4（横）1枚に、実寸で収める。幅30〜38ユニット（約41〜52mm）は、toio本体（31.8mm）の約1.3〜1.6倍
V3_CONDITIONS = CourseConditions(width=(30.0, 38.0), fit_a4=True)


# v4・v5のコースの説明（アプリの情報欄に出す）
V5_NOTES = {
    "oval": "楕円を基本にした、やさしい形です。",
    "fuji": "利用者が提供した、富士スピードウェイを線で描いた図（SVG）の形を、A4に収まるよう、等倍で縮小しました。道幅も、その分狭くしています（約22mm。toio本体より狭いですが、位置情報は車の中心で見るので、走れます）。曲がりがきつすぎる所だけ、少し丸めています。",
    "driving-school": "利用者が提供した、教習所の図（SVG）をもとに、1周にまとめた形です。外周の上辺・環状交差点・下辺・S字・左の縦道をたどります。交差点で交わる道や、縦列駐車・スラロームの区画は、入れていません。A4に収まるよう縮小し、道幅は約19mmです。",
}
V7_NOTES = {
    "oval": "v6と同じ形・大きさです。車に、旋回の限界を入れました。ゆるいカーブなら、最高速度のまま曲がれます。",
    "fuji": "v6と同じ形・大きさです。車に、旋回の限界を入れました。急なカーブには、速度を落として入らないと、外へ膨らみます。",
    "driving-school": "v6と同じ形・大きさです。車に、旋回の限界を入れました。直角に近い角は、速度を落とさないと、曲がりきれません。",
}
V8_NOTES = {  # 鈴鹿サーキットの説明は、コース集（k1）のものを使う
    "oval": "v7と同じ形・大きさです。ゆるいカーブなら、最高速度のまま曲がれます。",
    "fuji": "v7と同じ形・大きさです。急なカーブには、速度を落として入らないと、外へ膨らみます。",
}
V9_NOTES = {  # 鈴鹿サーキットの説明は、コース集（k2）のものを使う
    "oval": "v8と同じ形・大きさです。走行制約で、直進が最も速く、カーブではハンドルを切るほど遅くなります。",
    "fuji": "v8と同じ形・大きさです。走行制約で、直進が最も速く、急なカーブほど遅くなります。",
}
V6_NOTES = {
    "oval": "v5と同じ楕円の形を、A3に収まる最大の大きさにしました（道幅は約52mm）。",
    "fuji": "v5と同じ、富士スピードウェイの図（SVG）の形を、A3に収まる最大の大きさにしました。道幅も、A4版の約1.44倍（約32mm）です。曲がりがきつすぎる所だけ、少し丸めています。",
    "driving-school": "v5と同じ、教習所の図（SVG）をもとにした形を、A3に収まる最大の大きさにしました。道幅も、A4版の約1.44倍（約28mm）です。交差点で交わる道や、縦列駐車・スラロームの区画は、入れていません。",
}
V4_NOTES = {
    "oval": "楕円を基本にした、やさしい形です。",
    "fuji": "富士スピードウェイのカートコースの案内図を参考に、特徴（長いホームストレート・右端の折り返し・中央のS字・左の回り込み）を残して、A4に収まる形に簡略化しました。実物はうねるS字が連続しますが、toioが通れる道幅だとA4に収まらないため、S字は1つにしています。実際のコースとは、形も大きさも違います。",
    "driving-school": "教習所を模した形です。段差のクランク・S字・直角に近い角が続きます。交差点や8の字（コースが交わる形）は、扱えないため入れていません。",
}


def vehicle_params_for(version: str) -> VehicleParams:
    """その版のコースを計測したときの車両。

    v1・v2は旧い仮置き、v3〜v6は実寸（旋回の限界なし）、v7・v8・k1は旋回の限界あり（走行制約なし）、
    v9・k2以降は旋回の限界と走行制約（#563）の両方あり。
    """
    if version in ("v1", "v2"):
        return LEGACY_PARAMS
    if version in ("v3", "v4", "v5", "v6"):
        return UNLIMITED_TURN_PARAMS
    return NO_STEERING_SLOWDOWN_PARAMS if version in ("v7", "v8", "k1") else VehicleParams()


def build(version: str = VERSION) -> dict:
    courses = []
    for entry in COURSES_BY_VERSION[version]:
        cid, label, level, seed = entry[:4]
        if version in ("v8", "v9") and cid not in (V8_NOTES if version == "v8" else V9_NOTES):  # コース集のコース（鈴鹿サーキット）
            from .simulator import kart_courses

            source = next(c for c in kart_courses.KART_COURSES if c.id == entry[4])
            courses.append({**kart_courses.course_dict(source, "a3"), "label": label, "difficulty": level})
            continue
        if version == "v1":
            t = generate_track(seed)
        elif version in ("v4", "v5", "v6", "v7", "v8", "v9"):
            t = layout_track(entry[4], page="a3" if version in ("v6", "v7", "v8", "v9") else "a4")
        else:
            base = V3_CONDITIONS if version == "v3" else V2_CONDITIONS
            t = generate_track(seed, conditions=replace(base, shape=entry[4]))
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
        if version in ("v4", "v5", "v6", "v7", "v8", "v9"):
            course["note"] = {"v4": V4_NOTES, "v5": V5_NOTES, "v6": V6_NOTES, "v7": V7_NOTES, "v8": V8_NOTES, "v9": V9_NOTES}[version][cid]
        if version in ("v6", "v7", "v8", "v9"):
            course["page"] = "a3"  # 用紙（A3横）。印刷の案内に使う
        courses.append(course)
    out = {"version": version, "courses": courses}
    if version in ("v3", "v4", "v5", "v6", "v7", "v8", "v9"):  # アプリが、車の大きさ・速さを知るため
        p = vehicle_params_for(version)
        out["vehicle"] = {
            "wheel_base": round(p.wheel_base, 3),
            "max_speed": round(p.max_speed, 3),
            "body": round(mm_to_units(CUBE_BODY_MM), 3),
        }
        if p.max_lateral_accel > 0:
            out["vehicle"]["max_lateral_accel"] = p.max_lateral_accel  # 旋回の限界（v7以降。#184）
        if p.steering_min_speed_ratio < 1.0:
            out["vehicle"]["steering_min_speed_ratio"] = p.steering_min_speed_ratio  # 走行制約（v9以降。#563）
    return out


def load(path: Path = PATH) -> list[dict]:
    """固定コースの一覧。各要素に ``track``（Track）を加えて返す。"""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    params = vehicle_params_for(data.get("version", "v1"))
    out = []
    for c in data["courses"]:
        track = Track(c["centerline"], c["width"], closed=c["closed"], track_id=c["id"], name=c["label"])
        out.append({**c, "track": track, "vehicle_params": params})
    return out


def load_learning_courses() -> list[dict]:
    """クラウド学習の評価コース。現在の固定コースに、コース集の鈴鹿南コース・筑波サーキット・もてぎを足す（#476・#607・#614）。

    学習結果のシミュレーターはプレビューと同じ5本（富士・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・もてぎ）に
    するため、鈴鹿南コース・筑波サーキット・もてぎの走行も保存する。
    オーバルも計測して走行データを残すが、v9の集計（合計・完走数）には入れない（``SUMMARY_EXCLUDED``。#632）。
    """
    courses = load()
    extra = [c for c in load(path_for("k2")) if c["id"] in ("suzuka-south", "tsukuba-circuit", "mobility-resort-motegi")
             and not any(x["id"] == c["id"] for x in courses)]
    return [*courses, *extra]


def counted_ids(course_ids, version: str | None) -> list[str]:
    """集計に入れるコースのID。``version`` が ``None`` のときは、すべて入れる。"""
    excluded = SUMMARY_EXCLUDED.get(version, ())
    return [cid for cid in course_ids if cid not in excluded]


def summarize(lap_times: dict, respawns: dict, version: str | None = None) -> dict:
    """コースごとのタイム（未完走は ``None``）から、結果の集計を作る。``lap_times``・``respawns`` は、全コース分を残す。"""
    counted = counted_ids(lap_times, version)
    done = [lap_times[cid] for cid in counted if lap_times[cid] is not None]
    return {
        "completed": len(done),
        "courses": len(counted),
        "total_time": round(float(np.sum(done)), 2) if done else None,
        "lap_times": lap_times,
        "respawns": respawns,  # コースごとの、コースアウトの回数（一覧画面で見せる。#140）
    }


def run_benchmark(
    policy_factory: Callable[[RacingEnv], Callable], courses=None, action_mode: str = "continuous", reaction: str = "none",
    offtrack_mode: str = OFFTRACK_MODE, version: str | None = None,
) -> dict:
    """全固定コースを、同じ条件（固定スタート・決定的な方策）で走らせる。

    コースアウトしたら、その場で1回転して再開し、制限時間は長め（#82）。

    戻り値の ``lap_times`` は完走したコースだけ秒数が入り、未完走は ``None``。
    ``version`` を渡すと、その版で集計に入れないコース（``SUMMARY_EXCLUDED``）を、合計・完走数から外す（#632）。
    """
    from .learning.replay import run_lap

    courses = courses or load()
    laps = {
        c["id"]: run_lap(policy_factory, c["track"], action_mode, reaction, offtrack_mode, c.get("vehicle_params"))
        for c in courses
    }
    times = {cid: (lap["lap_time"] if lap["completed"] else None) for cid, lap in laps.items()}
    respawns = {cid: lap["respawns"] for cid, lap in laps.items()}
    return {"summary": summarize(times, respawns, version), "laps": laps}


if __name__ == "__main__":
    import sys

    version = sys.argv[1] if len(sys.argv) > 1 else VERSION
    path = path_for(version)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(build(version), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {path}")
