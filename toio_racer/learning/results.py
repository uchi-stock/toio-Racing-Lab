"""学習結果の永続化。

モデル・設定・固定コース別のタイム・走行軌跡を ``app/results/<run_id>/`` に保存し、
``app/results/index_<版>.json`` に一覧として登録する。スマホアプリがこの一覧から振り返る。
固定コースは版管理（``benchmark.py``）。走行軌跡は ``laps_<版>.json``。モデル（``model.zip``）は版に依らず共通。

``python -m toio_racer.learning.results --rebuild v2``  # 登録済みの全モデルを、再学習せず、v2のコースで計り直す
``python -m toio_racer.learning.results --drop-unmeasured v9,k2``  # モデルが無く未計測の結果を、この版の一覧から除く

``python -m toio_racer.learning.results --resummarize v9``  # 走らせ直さず、保存済みのタイムから、合計・完走数を作り直す（#632）

``python -m toio_racer.learning.results --baseline``  # Pure Pursuitを基準として登録
``python -m toio_racer.learning.results --model models/x/model.zip --name my_racer``
"""

from __future__ import annotations

import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

from .. import benchmark
from ..environment.racing_env import ACTION_MODES, RacingEnv
from ..simulator.generator import VALIDATION_SEEDS, CourseConditions
from ..controller.pure_pursuit import ADAPTIVE_NARROW, ADAPTIVE_WIDE
from .evaluate import (
    PolicyFactory,
    adaptive_pure_pursuit_factory,
    evaluate,
    model_factory,
    pure_pursuit_factory,
)

RESULTS_DIR = benchmark.PATH.parent
# 規則からの修正を学習する操作（残差）の基準は、規則そのもの（先読み距離と目標速度を規則で決める基準）と、同じ走りになる。基準を重ねて出さない
BASELINE_MODE = {"lookahead_speed_residual": "lookahead_speed"}
VALIDATION_EPISODES = 20  # 検証のコース数（学習に使っていない、別のシード）


def save_run(
    run_id: str,
    name: str,
    kind: str,
    policy_factory: PolicyFactory,
    *,
    model_path: str | None = None,
    meta: dict | None = None,
    results_dir: Path = RESULTS_DIR,
    created: str | None = None,
    action_mode: str = "continuous",
    reaction: str = "none",
    version: str = benchmark.VERSION,
) -> dict:
    """固定コースで計測し、結果を保存して一覧に登録する。同じ ``run_id`` は上書きする。"""
    results_dir = Path(results_dir)
    run_dir = results_dir / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    result = _measure(policy_factory, run_dir, version, action_mode, reaction)
    model_rel = None
    if model_path:
        shutil.copyfile(model_path, run_dir / "model.zip")
        model_rel = f"results/{run_id}/model.zip"

    entry = {
        "id": run_id,
        "name": name,
        "kind": kind,
        "action_mode": action_mode,
        "reaction": reaction,
        "offtrack": benchmark.OFFTRACK_MODE,  # 計測の条件（#82）。この項目が無い古い結果は、コースアウトで終了
        "created": created or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": model_rel,
        "summary": result["summary"],
        **(meta or {}),
    }
    entry["validation"] = measure_validation(
        policy_factory, action_mode=action_mode, reaction=reaction, course_conditions=entry.get("course_conditions"))
    _register(results_dir, version, entry)
    return entry


def measure_validation(policy_factory: PolicyFactory, *, action_mode: str, reaction: str, course_conditions=None) -> dict:
    """学習に使っていないシード（``VALIDATION_SEEDS``）のコースで、検証する（#123）。

    ``wide``: 広いランダムな道（これまでの検証）。``same``: 学習と同じ条件（例: 富士風）の、別のシードのコース。
    ``same`` は、学習の条件が分かる（既定の条件でない）ときだけ入る。
    """
    seeds = list(VALIDATION_SEEDS)[:VALIDATION_EPISODES]
    kw = dict(action_mode=action_mode, reaction=reaction, offtrack_mode=benchmark.OFFTRACK_MODE,
              time_limit_ratio=benchmark.TIME_LIMIT_RATIO)

    def brief(r: dict) -> dict:
        return {"completion_rate": round(r["completion_rate"], 3),
                "mean_lap_time": None if r["mean_lap_time"] is None else round(r["mean_lap_time"], 2)}

    out = {"episodes": len(seeds), "wide": brief(evaluate(policy_factory, seeds, **kw))}
    if isinstance(course_conditions, dict):
        out["same"] = brief(evaluate(policy_factory, seeds, conditions=CourseConditions.from_dict(course_conditions), **kw))
    return out


def measure_fixed(policy_factory, version: str, action_mode: str, reaction: str, courses=None) -> tuple[dict, dict]:
    """固定コース（指定の版）で計測する。戻り値は、``(計測の結果, 走行軌跡）``。走行軌跡は、``laps_<版>.json`` と同じ形。

    リポジトリへの保存（``save_run``）と、クラウドの学習ジョブ（``toio_racer.jobs.worker``。#142）が、同じ計測を使う。
    クラウド学習だけ、鈴鹿南コースを足したコース一覧を渡す（#476）。
    """
    courses = courses or benchmark.load(benchmark.path_for(version))
    result = benchmark.run_benchmark(policy_factory, courses=courses, action_mode=action_mode, reaction=reaction, version=version)
    laps = {
        cid: {
            "completed": lap["completed"], "lap_time": lap["lap_time"], "respawns": lap["respawns"], "frames": lap["frames"],
            **({"trace": lap["trace"]} if "trace" in lap else {}),  # 先読みを動的に変える制御の、走行ログ（#171）
        }
        for cid, lap in result["laps"].items()
    }
    return result, {"dt": RacingEnv(action_mode=action_mode).sub_dt, "laps": laps}


def _measure(policy_factory, run_dir: Path, version: str, action_mode: str, reaction: str) -> dict:
    """固定コース（指定の版）で計測し、走行軌跡を ``laps_<版>.json`` に書く。"""
    result, payload = measure_fixed(policy_factory, version, action_mode, reaction)
    (run_dir / f"laps_{version}.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return result


def main_run_ids(runs: list[dict]) -> set[str]:
    """プレビューの選択欄に出す「メイン」のモデルのID（#126）。残りは、アーカイブにする。

    - PPO: いちばん走れている1つ（固定コースの完走数が多い順。同じなら、合計タイムが短い順）
    - 基準（Pure Pursuit）: そのPPOと同じ操作方式（連続値／選択式）の**1つだけ**。比べる相手が、同じ条件になるため
    - 先読みを動的に変えるPure Pursuit（``adaptive_pure_pursuit``。#171）: いちばん走れている1つ。
      3つ目の種別として、PPO・基準と並べて見られる（基準は、PPOのものを、共通で使う）
    PPOが無い（完走した結果が無い）ときは、先頭の1つだけ（先読み調整があれば、それも加える）。
    未計測の結果（``unmeasured``。#339）は、再生できないため、選ばない。
    """
    runs = [r for r in runs if not r.get("unmeasured")]

    def best(kind: str) -> list[dict]:
        return sorted(
            (r for r in runs if r["kind"] == kind and r["summary"]["total_time"] is not None),
            key=lambda r: (-r["summary"]["completed"], r["summary"]["total_time"]),
        )

    def baseline_of(run: dict) -> str | None:
        base = [r for r in runs if r["kind"] == "pure_pursuit"]
        mode = run.get("action_mode", "continuous")
        mode = BASELINE_MODE.get(mode, mode)
        same = [r for r in base if r.get("action_mode", "continuous") == mode]
        return (same or base)[0]["id"] if (same or base) else None

    ppo, adaptive = best("ppo"), best("adaptive_pure_pursuit")
    if not ppo and not adaptive:
        return {runs[0]["id"]} if runs else set()
    keep: set[str] = set()
    # 基準（Pure Pursuit）は、1種類だけ出す（#228。違いが利用者に分からないため）。PPOがあれば、そのPPOと同じ操作方式の基準。
    # PPOが無いときだけ、先読み調整の基準
    tops = ppo[:1] + adaptive[:1]
    for top in tops:
        keep.add(top["id"])
    base_id = baseline_of((ppo or adaptive)[0])
    if base_id:
        keep.add(base_id)
    if not ppo and not base_id:
        keep.add(runs[0]["id"])
    return keep


def mark_archived(runs: list[dict]) -> list[dict]:
    """``main_run_ids`` 以外の結果に、``archived: true`` を付ける（メインからは外す）。データは消さない。"""
    keep = main_run_ids(runs)
    for r in runs:
        if r["id"] in keep:
            r.pop("archived", None)
        else:
            r["archived"] = True
    return runs


def _register(results_dir: Path, version: str, entry: dict) -> None:
    index_path = Path(results_dir) / f"index_{version}.json"
    index = (
        json.loads(index_path.read_text(encoding="utf-8"))
        if index_path.exists()
        else {"benchmark_version": version, "runs": []}
    )
    index["runs"] = mark_archived(sorted([r for r in index["runs"] if r["id"] != entry["id"]] + [entry], key=lambda r: r["created"]))
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")


def _course_count(version: str) -> int:
    """その版の固定コースのうち、集計に入れる本数。"""
    return len(benchmark.counted_ids([c["id"] for c in benchmark.load(benchmark.path_for(version))], version))


def _unmeasured_entry(old: dict, version: str) -> dict:
    """モデルが無く、``version`` を計測できない結果の登録内容（#339）。設定・検証は残し、タイムは空にする。画面は「未計測」と出す。"""
    entry = {k: v for k, v in old.items() if k != "archived"}
    entry["summary"] = {"completed": 0, "courses": _course_count(version), "total_time": None,
                        "lap_times": {}, "respawns": {}}
    entry["unmeasured"] = True
    return entry


def _registered(results_dir: Path, version: str) -> dict[str, dict]:
    """その版に、すでに登録されている結果（id → 内容）。"""
    path = results_dir / f"index_{version}.json"
    return {r["id"]: r for r in json.loads(path.read_text(encoding="utf-8"))["runs"]} if path.exists() else {}


def rebuild(version: str, source: str = "v1", results_dir: Path = RESULTS_DIR, *, revalidate: bool = True,
            allow_missing_models: bool = False) -> list[dict]:
    """登録済みの全ての結果を、再学習せずに、``version`` のコースで計り直して登録する。

    ``revalidate=False`` のときは、検証（学習に使っていない、ランダムなコース）を、元の結果のまま引き継ぐ。
    検証は、固定コースの版に依らないため、コース集（k1。#63）では、計り直さない（時間の節約）。
    ``allow_missing_models=True`` のときは、``model.zip`` が無いPPOの結果を、「未計測」として登録する（#339）。
    すでに計測した結果があれば、消さずに残す。モデルを置いて、もう一度実行すると、その結果だけが、計測に変わる。
    """
    results_dir = Path(results_dir)
    registered = _registered(results_dir, version)
    src = json.loads((results_dir / f"index_{source}.json").read_text(encoding="utf-8"))
    out = []
    for old in src["runs"]:
        run_dir = results_dir / old["id"]
        if allow_missing_models and old["kind"] == "ppo" and not (run_dir / "model.zip").exists():
            entry = registered.get(old["id"]) or _unmeasured_entry(old, version)
            # コースが増えた版では、計測済みのタイムを残したまま、コース数だけ今の数に合わせる（増えた分は未計測。#80）
            entry = {**entry, "summary": {**entry["summary"], "courses": _course_count(version)}}
            _register(results_dir, version, entry)
            out.append(entry)
            continue
        if old["kind"] == "pure_pursuit":
            factory = pure_pursuit_factory
        elif old["kind"] == "adaptive_pure_pursuit":
            factory = adaptive_pure_pursuit_factory
        else:
            from stable_baselines3 import PPO

            factory = model_factory(PPO.load(run_dir / "model.zip", device="cpu"))
        result = _measure(factory, run_dir, version, old.get("action_mode", "continuous"), old.get("reaction", "none"))
        entry = {**old, "offtrack": benchmark.OFFTRACK_MODE, "summary": result["summary"]}
        entry.pop("unmeasured", None)
        if revalidate or "validation" not in old:
            entry["validation"] = measure_validation(
                factory, action_mode=old.get("action_mode", "continuous"), reaction=old.get("reaction", "none"),
                course_conditions=old.get("course_conditions"))
        if version == "v5" and old["kind"] == "ppo" and old.get("action_mode") == "discrete" and "note" not in old:
            entry["note"] = (
                "古い操作（1回の前進が最大約50ユニット）で学習したモデルです。"
                "v5の操作（1回の前進は最大20ユニット）とは意味がずれるため、ほとんど走れません（スピンして再開しても、完走できるのはオーバルだけ）。再学習は #57 で扱います。"
            )
        _register(results_dir, version, entry)
        out.append(entry)
    return out


def drop_unmeasured(version: str, results_dir: Path = RESULTS_DIR) -> list[str]:
    """``version`` の一覧から、モデルが無く未計測の結果を除く（#633）。戻り値は、除いた結果のID。

    書き換えるのは、``index_<版>.json`` だけ。他の版の一覧と、結果のフォルダ（走行データ）は、変えない。
    """
    index_path = Path(results_dir) / f"index_{version}.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    dropped = [r["id"] for r in index["runs"] if r.get("unmeasured")]
    if dropped:
        index["runs"] = mark_archived([r for r in index["runs"] if r["id"] not in dropped])
        index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    return dropped


def fill_unmeasured(version: str, source_versions: list[str], results_dir: Path = RESULTS_DIR) -> list[dict]:
    """``version`` の未計測の結果を、同一コースの既存計測で埋める（#468）。

    モデルのファイルが無くても、コース形状・道幅・車両と、操作方式・反応・
    コースアウトの扱いが全て同じ計測が別の版にあれば、その走行がそのまま
    この版の計測になる（v8のオーバル・富士はv7、鈴鹿サーキットはコース集k1と同一）。
    条件が合う計測が1コースでも無ければ、途中で止めて何も登録しない。
    """
    results_dir = Path(results_dir)

    def bench(v: str) -> dict:
        return json.loads((results_dir / f"benchmark_{v}.json").read_text(encoding="utf-8"))

    target = bench(version)
    sources = [(v, bench(v), _registered(results_dir, v)) for v in source_versions if v != version]
    filled = []
    for entry in _registered(results_dir, version).values():
        if not entry.get("unmeasured"):
            continue
        laps, dt = {}, None
        for course in target["courses"]:
            cid = course["id"]
            found = None
            for sv, sdata, sruns in sources:
                scourse = next((c for c in sdata["courses"] if c["id"] == cid), None)
                srun = sruns.get(entry["id"])
                if scourse is None or srun is None or srun.get("unmeasured"):
                    continue
                same_course = (scourse["centerline"] == course["centerline"] and scourse["width"] == course["width"]
                               and sdata.get("vehicle") == target.get("vehicle"))
                same_conditions = all(srun.get(k, d) == entry.get(k, d) for k, d in
                                      (("action_mode", "continuous"), ("reaction", "none"), ("offtrack", benchmark.OFFTRACK_MODE)))
                if not (same_course and same_conditions) or cid not in srun["summary"].get("lap_times", {}):
                    continue
                payload = json.loads((results_dir / entry["id"] / f"laps_{sv}.json").read_text(encoding="utf-8"))
                lap = payload["laps"][cid]
                if lap["lap_time"] != srun["summary"]["lap_times"][cid] or lap["respawns"] != srun["summary"]["respawns"][cid]:
                    continue
                found = (payload["dt"], lap)
                break
            if found is None:
                raise ValueError(f"{entry['id']} の {cid} は、同一コースの既存計測が無いため埋められない")
            if dt is not None and dt != found[0]:
                raise ValueError(f"{entry['id']} の走行データの時間刻みが、コースごとに違う")
            dt, laps[cid] = found
        times = {cid: lap["lap_time"] for cid, lap in laps.items()}
        new = {**entry, "summary": benchmark.summarize(times, {cid: lap["respawns"] for cid, lap in laps.items()}, version)}
        new.pop("unmeasured", None)
        filled.append((new, {"dt": dt, "laps": laps}))
    for new, payload in filled:  # 全件そろってから書く（途中まで埋まった状態を作らない）
        (results_dir / new["id"] / f"laps_{version}.json").write_text(
            json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        _register(results_dir, version, new)
    return [new for new, _ in filled]


def resummarize(version: str, results_dir: Path = RESULTS_DIR) -> list[dict]:
    """``version`` の結果の集計（完走数・コース数・合計）を、登録済みのコースごとのタイムから作り直す（#632）。

    走らせ直さない。コースごとのタイムと、走行データ（``laps_<版>.json``）は、変えない。
    """
    index_path = Path(results_dir) / f"index_{version}.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    for run in index["runs"]:
        s = run["summary"]
        run["summary"] = {**s, **benchmark.summarize(s.get("lap_times", {}), s.get("respawns", {}), version),
                          "courses": _course_count(version)}
    index["runs"] = mark_archived(index["runs"])
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    return index["runs"]


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--baseline", action="store_true", help="Pure Pursuitを基準として登録する")
    p.add_argument("--adaptive", action="store_true", help="先読みを動的に変えるPure Pursuitを登録する（連続値の操作だけ。#171）")
    p.add_argument("--model", help="登録する学習済みモデル(zip)。同じフォルダのmeta.jsonも取り込む")
    p.add_argument("--name", help="表示名")
    p.add_argument("--id", help="結果ID（省略時は 日付-名前）")
    p.add_argument("--action-mode", choices=list(ACTION_MODES), default="continuous")
    p.add_argument("--reaction", choices=["none", "fast", "human"], default="none", help="反応の速さ")
    p.add_argument("--rebuild", metavar="版", help="登録済みの全結果を、この版のコースで計り直す（学習はしない）")
    p.add_argument("--resummarize", metavar="版", help="この版の合計・完走数を、登録済みのコースごとのタイムから作り直す（走らせ直さない）")
    p.add_argument("--fill-unmeasured", metavar="版",
                   help="この版の未計測の結果を、同一コースの既存計測で埋める（--from に元の版をカンマ区切りで指定）")
    p.add_argument("--drop-unmeasured", metavar="版",
                   help="この版の一覧から、未計測の結果を除く（版はカンマ区切りで複数指定できる。他の版と走行データは、残す）")
    p.add_argument("--from", dest="source", default="v1", help="--rebuild / --fill-unmeasured の元の版")
    p.add_argument("--keep-validation", action="store_true", help="--rebuild のとき、検証（ランダムなコース）を計り直さず、元の結果を引き継ぐ")
    p.add_argument("--allow-missing-models", action="store_true",
                   help="--rebuild のとき、model.zip が無いPPOの結果を、「未計測」として登録する（計測済みなら、そのまま残す）")
    args = p.parse_args(argv)
    if args.resummarize:
        for e in resummarize(args.resummarize):
            print(e["id"], "未計測" if e.get("unmeasured") else json.dumps(e["summary"], ensure_ascii=False))
        return
    if args.drop_unmeasured:
        for version in args.drop_unmeasured.split(","):
            for run_id in drop_unmeasured(version):
                print(version, run_id)
        return
    if args.fill_unmeasured:
        for e in fill_unmeasured(args.fill_unmeasured, args.source.split(",")):
            print(e["id"], json.dumps(e["summary"], ensure_ascii=False))
        return
    if args.rebuild:
        for e in rebuild(args.rebuild, args.source, revalidate=not args.keep_validation, allow_missing_models=args.allow_missing_models):
            print(e["id"], "未計測" if e.get("unmeasured") else json.dumps(e["summary"], ensure_ascii=False))
        return
    if args.adaptive:
        if args.action_mode != "continuous":
            p.error("--adaptive は、連続値の操作（--action-mode continuous）だけに対応しています")
        entry = save_run(
            "adaptive-pure-pursuit", "Adaptive Pure Pursuit（先読み調整）", "adaptive_pure_pursuit",
            adaptive_pure_pursuit_factory,
            meta={"controller": {"wide": ADAPTIVE_WIDE, "narrow": ADAPTIVE_NARROW, "narrow_below_width": 24.0}},
        )
    elif args.baseline:
        if args.action_mode == "discrete":
            entry = save_run("pure-pursuit-discrete", "Pure Pursuit（選択式）", "pure_pursuit",
                             pure_pursuit_factory, action_mode="discrete")
        elif args.action_mode in ("lookahead", "lookahead_speed", "lookahead_speed_residual"):
            # 先読み方式の基準: 先読み距離（と目標速度）も、規則で決める（#287）。PPOと、同じ行動の形で比べる
            what = {"lookahead": "先読み距離", "lookahead_speed": "先読み距離と目標速度", "lookahead_speed_residual": "規則からの修正が0の、規則そのもの"}[args.action_mode]
            entry = save_run(f"pure-pursuit-{args.action_mode.replace('_', '-')}", f"Pure Pursuit（{what}を規則で決める）", "pure_pursuit",
                             pure_pursuit_factory, action_mode=args.action_mode)
        else:
            entry = save_run("pure-pursuit", "Pure Pursuit（基準）", "pure_pursuit", pure_pursuit_factory)
    elif args.model:
        from stable_baselines3 import PPO

        name = args.name or Path(args.model).parent.name
        meta_path = Path(args.model).with_name("meta.json")
        train_meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
        keep = ("timesteps", "train_seconds", "seed", "n_envs", "hyperparameters", "reward_config", "resume_from")
        meta = {k: train_meta[k] for k in keep if k in train_meta}
        model = PPO.load(args.model, device="cpu")
        entry = save_run(
            args.id or f"{_today()}-{name}", name, "ppo", model_factory(model), model_path=args.model, meta=meta,
            action_mode=args.action_mode, reaction=args.reaction,
        )
    else:
        p.error("--baseline、--adaptive、--model のどれかを指定してください")
    print(json.dumps(entry["summary"], ensure_ascii=False))


if __name__ == "__main__":
    main()
