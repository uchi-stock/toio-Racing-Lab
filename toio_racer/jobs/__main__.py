"""ジョブの操作（コンテナの入口にもなる）。

    python -m toio_racer.jobs estimate --mode standard --action-mode discrete
    python -m toio_racer.jobs run --request request.json --store-dir jobs --out-dir models
    python -m toio_racer.jobs worker --training-id <ID>   # クラウド（ECS Fargate）の入口。環境変数 JOB_TABLE・MODEL_BUCKET

``run`` は、依頼（JSON）を受け付けて、予算を確認し、学習する。学習は1日の上限（#27）の対象。
"""

from __future__ import annotations

import argparse
import json
import sys

from . import cost
from .runner import JobRequestError, run_job, submit_job, train_with_pipeline, validate_request
from .store import LocalJobStore


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="python -m toio_racer.jobs")
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("estimate", help="学習の実行時間と費用の概算を表示する（学習は実行しない）")
    e.add_argument("--mode", choices=list(cost.MODES))
    e.add_argument("--timesteps", type=int)
    e.add_argument("--action-mode", default="continuous")
    e.add_argument("--reaction", default="none")
    e.add_argument("--budget", type=float, default=cost.DEFAULT_BUDGET)
    e.add_argument("--on-demand", action="store_true", help="Spotでなく通常のFargateで計算する")
    r = sub.add_parser("run", help="依頼を受け付けて、学習する")
    r.add_argument("--request", required=True, help="依頼のJSON（user_id, training_config, reward_config, track_set, parent_model_id）")
    r.add_argument("--store-dir", default="jobs")
    r.add_argument("--out-dir", default="models")
    r.add_argument("--budget", type=float, default=cost.DEFAULT_BUDGET)
    w = sub.add_parser("worker", help="クラウドの学習ジョブを、1つ実行する（保存先は、環境変数 JOB_TABLE・MODEL_BUCKET）")
    w.add_argument("--training-id", required=True)
    w.add_argument("--work-dir", default="/tmp/work")
    args = p.parse_args(argv)

    if args.cmd == "worker":
        from .worker import main_worker

        return main_worker(args.training_id, args.work_dir)

    if args.cmd == "estimate":
        tc = {"mode": args.mode} if args.mode else {}
        if args.timesteps:
            tc["timesteps"] = args.timesteps
        tc.update(action_mode=args.action_mode, reaction=args.reaction)
        try:
            tc, _, _ = validate_request(tc, None, None)
        except JobRequestError as e:
            print(f"エラー: {e}", file=sys.stderr)
            return 2
        res = cost.Resources(spot=not args.on_demand)
        est = cost.estimate(tc["timesteps"], tc["action_mode"], tc["reaction"], res)
        ok, reason = cost.check_budget(est, args.budget)
        print(json.dumps({**est.to_dict(), "timesteps": tc["timesteps"], "budget": args.budget, "allowed": ok,
                          "reason": reason, "max_seconds": round(cost.max_seconds_for_budget(args.budget, res), 1)},
                         ensure_ascii=False, indent=1))
        return 0 if ok else 3

    req = json.load(open(args.request, encoding="utf-8"))
    store = LocalJobStore(args.store_dir)
    try:
        job = submit_job(store, user_id=req["user_id"], training_config=req.get("training_config", {}),
                         reward_config=req.get("reward_config"), track_set=req.get("track_set"),
                         parent_model_id=req.get("parent_model_id"), budget=args.budget)
    except JobRequestError as e:
        print(f"エラー: {e}", file=sys.stderr)
        return 2
    print(f"受け付けました: {job.training_id} ({job.status.value}) 概算 ${job.estimated_cost:.4f}")
    if job.status.value != "QUEUED":
        print(job.error, file=sys.stderr)
        return 3
    job = run_job(store, job.training_id, lambda j, **kw: train_with_pipeline(j, out_dir=args.out_dir, **kw))
    print(json.dumps({"training_id": job.training_id, "status": job.status.value, "actual_cost_estimate": job.actual_cost_estimate,
                      "model_uri": job.model_uri, "error": job.error}, ensure_ascii=False, indent=1))
    return 0 if job.status.value == "COMPLETED" else 1


if __name__ == "__main__":
    raise SystemExit(main())
