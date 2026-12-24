"""PPO学習（ヘッドレス・CPU）。

``python -m toio_racer.learning.train --timesteps 200000 --name my_racer``

出力: ``models/<name>/model.zip`` と ``meta.json``（再現に必要な設定・所要時間・評価結果）。
学習はNumPyのシミュレーターだけで動き、描画しない。クラウド（Fargate 1 vCPU）を想定し、
PyTorchのスレッド数は1にしている。
"""

from __future__ import annotations

import argparse
import json
import os
import time

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback, EvalCallback
from stable_baselines3.common.env_util import make_vec_env
from stable_baselines3.common.monitor import Monitor

from .. import flags, guard
from ..environment.racing_env import ACTION_MODES, RacingEnv
from ..environment.reward import RewardConfig
from ..simulator.generator import TRAIN_SEEDS, VALIDATION_SEEDS, CourseConditions
from .evaluate import evaluate, model_factory, pure_pursuit_factory

# 学習中の、1周あたりに再開できる回数。None=上限なし（アプリの計測・再生と同じ。#134。以前は、計測が3回、学習が10回だった）
TRAIN_MAX_RESPAWNS = None
# 学習中の制限時間（最高速度に対する、走り切るべき平均速度の割合）。アプリの計測（benchmark.TIME_LIMIT_RATIO）と同じにする。
# 短い（0.25）と、遅いAIは完走のボーナスを一度も経験できず、遅いままになる（#93）
TRAIN_TIME_LIMIT_RATIO = 0.1 / 2.25  # #112で10%の1.5倍、#129でさらに1.5倍（10%の2.25倍の長さ）にした


class JobCallback(BaseCallback):
    """クラウドの学習ジョブ向けの制御（#4）。

    - 実行時間の上限（``max_seconds``）を超えたら、学習を止める
    - 一定のステップごとに、チェックポイントを保存する（Spotの中断からの再開に使う）
    - 進捗を通知する（``on_progress(done, total)``）
    """

    def __init__(self, *, total, max_seconds=None, checkpoint_every=None, checkpoint_path=None,
                 on_progress=None, on_checkpoint=None, clock=time.monotonic):
        super().__init__()
        self.total, self.max_seconds = total, max_seconds
        self.checkpoint_every, self.checkpoint_path = checkpoint_every, checkpoint_path
        self.on_progress, self.on_checkpoint = on_progress, on_checkpoint
        self.clock, self.stopped_by_time_limit, self.last_done = clock, False, 0
        self._t0 = None
        self._next_checkpoint = checkpoint_every

    def _on_training_start(self) -> None:
        self._t0 = self.clock()

    def _on_step(self) -> bool:
        done = self.last_done = self.num_timesteps
        if self.on_progress:
            self.on_progress(done, self.total)
        if self.checkpoint_every and self.checkpoint_path and done >= self._next_checkpoint:
            self.model.save(self.checkpoint_path)
            self._next_checkpoint = done + self.checkpoint_every
            if self.on_checkpoint:
                self.on_checkpoint(self.checkpoint_path, done)
        if self.max_seconds is not None and self.clock() - self._t0 > self.max_seconds:
            self.stopped_by_time_limit = True
            if self.checkpoint_path:  # 止める前に、そこまでの学習を残す
                self.model.save(self.checkpoint_path)
                if self.on_checkpoint:
                    self.on_checkpoint(self.checkpoint_path, done)
            return False
        return True


def train(
    *,
    timesteps: int,
    name: str,
    out_dir: str = "models",
    seed: int = 0,
    n_envs: int = 4,
    learning_rate: float = 3e-4,
    batch_size: int = 256,
    n_steps: int = 512,
    gamma: float = 0.99,
    ent_coef: float = 0.0,
    reward_config: RewardConfig | None = None,
    eval_episodes: int = 20,
    resume_from: str | None = None,
    publish: bool = False,
    action_mode: str = "continuous",
    reaction: str = "none",
    offtrack_mode: str = "respawn",
    train_offtrack_mode: str = "gameover",
    conditions: CourseConditions | None = None,
    max_seconds: float | None = None,
    checkpoint_every: int | None = None,
    on_progress=None,
    on_checkpoint=None,
) -> dict:
    # 学習を始める前に、フラグと1日の上限を確認する（無効・上限超過なら、ここで止まる）
    remaining = guard.authorize_training()
    print(f"学習を開始します（今日の残り {remaining}回）")
    if publish and not flags.is_enabled("publish_results"):
        raise guard.TrainingNotAllowed("結果の公開（publish_results）が無効です")
    torch.set_num_threads(1)
    reward_config = reward_config or RewardConfig()
    path = os.path.join(out_dir, name)
    os.makedirs(path, exist_ok=True)

    env = make_vec_env(
        RacingEnv, n_envs=n_envs, seed=seed, env_kwargs={"seeds": TRAIN_SEEDS, "reward_config": reward_config, "action_mode": action_mode, "reaction": reaction, "conditions": conditions,
                    "offtrack_mode": train_offtrack_mode, "max_respawns": TRAIN_MAX_RESPAWNS, "time_limit_ratio": TRAIN_TIME_LIMIT_RATIO}
    )  # 学習中は、コースアウトで終了する（#179。再開すると、コースアウトが、ノイズと、時間の損だけになる）
    eval_env = Monitor(
        RacingEnv(seeds=list(VALIDATION_SEEDS)[:10], reward_config=reward_config, action_mode=action_mode, reaction=reaction,
                  offtrack_mode=train_offtrack_mode, max_respawns=TRAIN_MAX_RESPAWNS, time_limit_ratio=TRAIN_TIME_LIMIT_RATIO)
    )
    callback = EvalCallback(
        eval_env,
        eval_freq=max(timesteps // 10 // n_envs, 1),
        n_eval_episodes=10,
        log_path=path,
        deterministic=True,
        verbose=0,
    )
    if resume_from:
        model = PPO.load(resume_from, env=env, device="cpu")
    else:
        model = PPO(
            "MlpPolicy",
            env,
            learning_rate=learning_rate,
            batch_size=batch_size,
            n_steps=n_steps,
            gamma=gamma,
            ent_coef=ent_coef,
            seed=seed,
            device="cpu",
            verbose=0,
        )
    job_cb = JobCallback(
        total=timesteps, max_seconds=max_seconds, checkpoint_every=checkpoint_every,
        checkpoint_path=os.path.join(path, "checkpoint.zip"), on_progress=on_progress, on_checkpoint=on_checkpoint,
    )
    t0 = time.time()
    model.learn(total_timesteps=timesteps, callback=[callback, job_cb], reset_num_timesteps=not resume_from)
    train_seconds = time.time() - t0
    model.save(os.path.join(path, "model.zip"))
    # 難しい条件で、コースを生成できず、使わなかったシード（#283）。環境ごとに、持っている
    skipped = sorted({sd for lst in env.get_attr("skipped_seeds") for sd in lst})

    seeds = list(VALIDATION_SEEDS)[:eval_episodes]
    meta = {
        "name": name,
        "timesteps": timesteps,
        "train_seconds": round(train_seconds, 1),
        "steps_per_second": round(timesteps / train_seconds, 1),
        "stopped_by_time_limit": job_cb.stopped_by_time_limit,
        "timesteps_done": job_cb.last_done,
        "seed": seed,
        "action_mode": action_mode,
        "reaction": reaction,
        "offtrack_mode": offtrack_mode,  # 計測（検証・固定コース）の扱い。アプリの結果と同じ
        "train_offtrack_mode": train_offtrack_mode,  # 学習中の扱い（#179）
        "time_limit_ratio": TRAIN_TIME_LIMIT_RATIO,
        "course_conditions": conditions.to_dict() if conditions else "default",
        "skipped_seeds": skipped,  # コースを生成できず、学習に使わなかったシード（#283）
        "n_envs": n_envs,
        "hyperparameters": {
            "learning_rate": learning_rate,
            "batch_size": batch_size,
            "n_steps": n_steps,
            "gamma": gamma,
            "ent_coef": ent_coef,
        },
        "reward_config": reward_config.to_dict(),
        "resume_from": resume_from,
        "validation": {
            "ppo": evaluate(model_factory(model), seeds, reward_config=reward_config, action_mode=action_mode, reaction=reaction,
                            offtrack_mode=offtrack_mode, time_limit_ratio=TRAIN_TIME_LIMIT_RATIO),
            "pure_pursuit": evaluate(
                pure_pursuit_factory, seeds, reward_config=reward_config, action_mode=action_mode, reaction=reaction,
                offtrack_mode=offtrack_mode, time_limit_ratio=TRAIN_TIME_LIMIT_RATIO,
            ),
        },
    }
    with open(os.path.join(path, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    if publish:
        from .results import _today, save_run

        keep = ("timesteps", "train_seconds", "seed", "n_envs", "hyperparameters", "reward_config", "resume_from", "course_conditions",
                "train_offtrack_mode")
        save_run(
            f"{_today()}-{name}",
            name,
            "ppo",
            model_factory(model),
            model_path=os.path.join(path, "model.zip"),
            meta={k: meta[k] for k in keep},
            action_mode=action_mode,
            reaction=reaction,
        )
    return meta


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--timesteps", type=int, default=100_000)
    p.add_argument("--name", default="default")
    p.add_argument("--out-dir", default="models")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--n-envs", type=int, default=4)
    p.add_argument("--learning-rate", type=float, default=3e-4)
    p.add_argument("--batch-size", type=int, default=256)
    p.add_argument("--n-steps", type=int, default=512)
    p.add_argument("--gamma", type=float, default=0.99)
    p.add_argument("--ent-coef", type=float, default=0.0)
    p.add_argument("--reward", action="append", default=[], metavar="KEY=VALUE",
                   help="報酬の重みを変える。例: --reward speed=0.5（複数指定可）")
    p.add_argument("--action-mode", choices=list(ACTION_MODES), default="continuous",
                   help="continuous=連続値 / discrete=実機に合わせた選択式の操作 / lookahead=Pure Pursuitの先読み距離だけを学習（#171 Phase 2） / lookahead_speed=先読み距離と目標速度を学習（Phase 3b） / lookahead_speed_residual=規則の値からの修正を学習（0＝規則そのもの。Phase 3c）")
    p.add_argument("--reaction", choices=["none", "fast", "human"], default="none",
                   help="反応の速さ（human=人間並み / fast=速い / none=制限なし）")
    p.add_argument("--offtrack", dest="offtrack_mode", choices=["respawn", "gameover"], default="respawn",
                   help="コースアウトの扱い。respawn=スピンして中央へ戻り再開（時間のロスで損をする）/ gameover=その場で終了")
    p.add_argument("--train-offtrack", dest="train_offtrack_mode", choices=["respawn", "gameover"], default="gameover",
                   help="学習中のコースアウトの扱い。gameover=その場で終了（既定。#179）/ respawn=スピンして再開。計測は --offtrack のまま")
    p.add_argument("--difficulty", choices=["normal", "easy", "standard", "hard", "expert"],
                   help="学習に使うコースの難易度（省略時は、全ての範囲からランダム）")
    p.add_argument("--course", action="append", default=[], metavar="KEY=MIN-MAX",
                   help="コース条件の範囲を上書きする。例: --course width=40-60（width / size / complexity / aspect）")
    p.add_argument("--resume-from", help="継続学習する既存モデル(zip)")
    p.add_argument("--publish", action="store_true", help="固定コースで計測し、結果をapp/results/に保存する")
    args = p.parse_args(argv)
    reward = RewardConfig(**{k: float(v) for k, v in (kv.split("=", 1) for kv in args.reward)})
    conditions = None
    if args.difficulty or args.course:
        base = CourseConditions.preset(args.difficulty) if args.difficulty else None
        conditions = CourseConditions.parse(args.course, base)
    kw = {k: v for k, v in vars(args).items() if k not in ("out_dir", "reward", "difficulty", "course")}
    kw["conditions"] = conditions
    meta = train(out_dir=args.out_dir, reward_config=reward, **kw)
    print(json.dumps(meta, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
