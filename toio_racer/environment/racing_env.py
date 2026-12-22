"""Gymnasium環境。

- Observation: 13次元（``observation.py`` 参照）
- Action: 2つのモード
  - ``continuous``: ``[left_motor, right_motor]``、各-1.0〜1.0。制御周期は ``dt``（既定0.05秒）
  - ``discrete``: 実機に合わせた選択式の11種類（``actions.py`` 参照）。1回の操作は一定時間続く
- 終了: ゴール（一周）/ コースアウト。打ち切り: 制限時間
- コースは ``tracks``（固定のコース群）か ``seeds``（シードから生成）で指定する
"""

from __future__ import annotations

import math
from typing import Sequence

import gymnasium as gym
import numpy as np
from gymnasium import spaces

from .. import flags
from ..simulator.generator import TRAIN_SEEDS, generate_track
from ..simulator.track import Track
from ..simulator.vehicle import Vehicle, VehicleParams
from .actions import ActionSet
from .human_like import get as get_reaction
from .observation import OBS_DIM, build_observation
from .reward import RewardConfig, step_reward

MIN_SPEED_RATIO = 0.25  # この平均速度（対最大速度）で走れば制限時間内に完走できる


class RacingEnv(gym.Env):
    metadata = {"render_modes": ["rgb_array", "human"], "render_fps": 20}

    def __init__(
        self,
        *,
        tracks: Sequence[Track] | None = None,
        seeds: Sequence[int] | None = None,
        reward_config: RewardConfig | None = None,
        vehicle_params: VehicleParams | None = None,
        dt: float = 0.05,
        randomize_start: bool = True,
        render_mode: str | None = None,
        action_mode: str = "continuous",
        action_set: ActionSet | None = None,
        reaction: str = "none",
    ):
        super().__init__()
        if tracks is not None and seeds is not None:
            raise ValueError("tracksとseedsは同時に指定できません")
        if action_mode not in ("continuous", "discrete"):
            raise ValueError("action_modeは continuous か discrete を指定してください")
        self._fixed_tracks = list(tracks) if tracks is not None else None
        self._seeds = list(seeds) if seeds is not None else list(TRAIN_SEEDS)
        self._cache: dict[int, Track] = {}
        self.reward_config = reward_config or RewardConfig()
        self.vehicle = Vehicle(vehicle_params)
        self.dt = dt
        self.randomize_start = randomize_start
        self.render_mode = render_mode
        self.action_mode = action_mode
        self.discrete = action_mode == "discrete"
        if self.discrete and not flags.is_enabled("discrete_actions"):
            raise RuntimeError("選択式の操作（discrete_actions）は無効です")
        self.action_set = action_set or ActionSet()
        self.reaction = get_reaction(reaction)
        p = self.vehicle.params
        self.discrete_actions = self.action_set.build(p.wheel_base, p.max_speed) if self.discrete else []
        # 1ステップの刻み（再生用の記録の刻みでもある）。報酬の正規化に使う基準時間も同じ
        self.sub_dt = self.action_set.sub_dt if self.discrete else dt
        # 連続値の操作は、判断の間隔のあいだ同じ操作を続ける（制限なしは1ステップごとに判断する）
        self.repeat = 1 if self.discrete or reaction == "none" else max(1, round(self.reaction.decision_interval / dt))
        self._ref_time = self.action_set.step_time if self.discrete else dt * self.repeat
        self.observation_space = spaces.Box(-1.0, 1.0, (OBS_DIM,), dtype=np.float32)
        self.action_space = (
            spaces.Discrete(len(self.discrete_actions))
            if self.discrete
            else spaces.Box(-1.0, 1.0, (2,), dtype=np.float32)
        )
        self.track: Track | None = None
        self._renderer = None

    # --- コース選択 ---
    def _pick_track(self) -> Track:
        if self._fixed_tracks is not None:
            return self._fixed_tracks[int(self.np_random.integers(len(self._fixed_tracks)))]
        seed = self._seeds[int(self.np_random.integers(len(self._seeds)))]
        if seed not in self._cache:
            self._cache[seed] = generate_track(seed)
        return self._cache[seed]

    def _pose(self) -> list[float]:
        v = self.vehicle
        return [round(v.x, 2), round(v.y, 2), round(v.theta, 3)]

    # --- Gymnasium API ---
    def reset(self, *, seed: int | None = None, options: dict | None = None):
        super().reset(seed=seed)
        self.track = track = self._pick_track()
        s0 = float(self.np_random.uniform(0.0, track.length)) if (
            self.randomize_start and track.closed
        ) else 0.0
        base = track.points_at(s0)[0]
        heading = track.heading_at(s0)
        offset = float(self.np_random.uniform(-0.3, 0.3)) * track.half_width if self.randomize_start else 0.0
        jitter = float(self.np_random.uniform(-0.3, 0.3)) if self.randomize_start else 0.0
        normal = np.array([-math.sin(heading), math.cos(heading)])
        pos = base + normal * offset
        self.vehicle.reset(pos[0], pos[1], heading + jitter)
        s, lateral, th, self._seg = track.project(pos)
        self._s = s
        self._progress = 0.0
        self._steps = 0
        self._elapsed = 0.0
        self._prev_cmd = np.zeros(2, dtype=np.float32)
        self._max_time = math.ceil(
            track.length / (MIN_SPEED_RATIO * self.vehicle.params.max_speed * self.dt)
        ) * self.dt
        self._trail = [pos.copy()]
        self._poses = [self._pose()]
        self._last_reward = 0.0
        self._lateral, self._track_heading = lateral, th
        obs = build_observation(track, self.vehicle, s, lateral, th)
        # 反応の遅れがあるときは、過去の観測を覚えておく（遅れの分だけ前の観測を渡すため）
        self._obs_hist = [(0.0, obs)] if self.reaction.delay > 0 else []
        return obs, {"track_id": track.track_id}

    def _delayed_obs(self, current: np.ndarray) -> np.ndarray:
        """反応の遅れの分だけ前の観測を返す（遅れが無ければ現在の観測）。"""
        if not self._obs_hist:
            return current
        target = self._elapsed - self.reaction.delay
        chosen = self._obs_hist[0][1]
        for t, o in self._obs_hist:
            if t > target:
                break
            chosen = o
        # 遅れより古い記録は捨てる（直近の1件は残す）
        while len(self._obs_hist) > 2 and self._obs_hist[1][0] <= target:
            self._obs_hist.pop(0)
        return chosen

    def step(self, action):
        track = self.track
        if self.discrete:
            act = self.discrete_actions[int(np.asarray(action).item())]
            cmd = np.array([act.left, act.right], dtype=np.float32)
            n = act.steps
        else:
            cmd = np.clip(np.asarray(action, dtype=np.float32), -1.0, 1.0)
            n = self.repeat
        half = track.half_width
        ds_total, spent = 0.0, 0.0
        off_track = finished = False
        for _ in range(n):
            self.vehicle.step(cmd, self.sub_dt)
            s, lateral, th, self._seg = track.project(self.vehicle.pos, hint=self._seg)
            ds = track.progress_delta(self._s, s)
            self._s = s
            self._progress += ds
            ds_total += ds
            spent += self.sub_dt
            self._elapsed += self.sub_dt
            self._trail.append(self.vehicle.pos.copy())
            self._poses.append(self._pose())
            if self.reaction.delay > 0:
                self._obs_hist.append(
                    (self._elapsed, build_observation(track, self.vehicle, s, lateral, th))
                )
            off_track = abs(lateral) > half
            finished = (
                self._progress >= track.length if track.closed else s >= track.length - track.spacing
            )
            if off_track or finished:
                break
        self._steps += 1
        self._lateral, self._track_heading = lateral, th
        truncated = (not off_track) and (not finished) and self._elapsed >= self._max_time - 1e-9

        vmax = self.vehicle.params.max_speed
        obs_now = build_observation(track, self.vehicle, s, lateral, th)  # 報酬の計算には、遅れの無い観測を使う
        obs = self._delayed_obs(obs_now)
        du = float(np.linalg.norm(cmd - self._prev_cmd) / 2.0)
        reward = step_reward(
            self.reward_config,
            progress=ds_total / (vmax * self._ref_time),
            speed=self.vehicle.speed / vmax,
            lateral=lateral / half,
            heading=float(obs_now[1]),
            action_delta=du,
            off_track=off_track,
            finished=finished,
        )
        self._prev_cmd = cmd
        self._last_reward = reward
        info = {
            "lateral": lateral,
            "progress": self._progress,
            "off_track": off_track,
            "is_success": finished,
            "speed": self.vehicle.speed,
            "action_delta": du,
            "elapsed": self._elapsed,
            "substeps": int(round(spent / self.sub_dt)),
        }
        if finished:
            info["lap_time"] = round(self._elapsed, 3)
        if self.render_mode == "human":
            self.render()
        return obs, float(reward), bool(off_track or finished), bool(truncated), info

    # --- 描画 ---
    def render(self):
        if self.render_mode is None:
            return None
        if self._renderer is None:
            from ..simulator.renderer import Renderer

            self._renderer = Renderer(human=self.render_mode == "human")
        return self._renderer.draw(self)

    def close(self):
        if self._renderer is not None:
            self._renderer.close()
            self._renderer = None
