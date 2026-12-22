"""学習結果の永続化。

モデル・設定・固定コース別のタイム・走行軌跡を ``app/results/<run_id>/`` に保存し、
``app/results/index.json`` に一覧として登録する。スマホアプリがこの一覧から振り返る。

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
from ..environment.racing_env import RacingEnv
from .evaluate import PolicyFactory, model_factory, pure_pursuit_factory

RESULTS_DIR = benchmark.PATH.parent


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
) -> dict:
    """固定コースで計測し、結果を保存して一覧に登録する。同じ ``run_id`` は上書きする。"""
    results_dir = Path(results_dir)
    run_dir = results_dir / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    result = benchmark.run_benchmark(policy_factory, action_mode=action_mode, reaction=reaction)
    laps = {
        cid: {"completed": lap["completed"], "lap_time": lap["lap_time"], "frames": lap["frames"]}
        for cid, lap in result["laps"].items()
    }
    (run_dir / "laps.json").write_text(
        json.dumps({"dt": RacingEnv(action_mode=action_mode).sub_dt, "laps": laps}, separators=(",", ":")), encoding="utf-8"
    )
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
        "created": created or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": model_rel,
        "summary": result["summary"],
        **(meta or {}),
    }
    index_path = results_dir / "index.json"
    index = (
        json.loads(index_path.read_text(encoding="utf-8"))
        if index_path.exists()
        else {"benchmark_version": benchmark.VERSION, "runs": []}
    )
    index["runs"] = sorted(
        [r for r in index["runs"] if r["id"] != run_id] + [entry], key=lambda r: r["created"]
    )
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    return entry


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--baseline", action="store_true", help="Pure Pursuitを基準として登録する")
    p.add_argument("--model", help="登録する学習済みモデル(zip)。同じフォルダのmeta.jsonも取り込む")
    p.add_argument("--name", help="表示名")
    p.add_argument("--id", help="結果ID（省略時は 日付-名前）")
    p.add_argument("--action-mode", choices=["continuous", "discrete"], default="continuous")
    p.add_argument("--reaction", choices=["none", "fast", "human"], default="none", help="反応の速さ")
    args = p.parse_args(argv)
    if args.baseline:
        if args.action_mode == "discrete":
            entry = save_run("pure-pursuit-discrete", "Pure Pursuit（選択式）", "pure_pursuit",
                             pure_pursuit_factory, action_mode="discrete")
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
        p.error("--baseline か --model を指定してください")
    print(json.dumps(entry["summary"], ensure_ascii=False))


if __name__ == "__main__":
    main()
