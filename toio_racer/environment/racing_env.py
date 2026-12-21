"""Gymnasium環境。

- Observation: 13次元（``observation.py`` 参照）
- Action: ``[left_motor, right_motor]``、各-1.0〜1.0
- 終了: ゴール（一周）/ コースアウト。打ち切り: 最大ステップ数
- コースは ``tracks``（固定のコース群）か ``seeds``（シードから生成）で指定する
"""

from __future__ import annotations

import math
from typing import Sequence

import gymnasium as gym
import numpy as np
from gymnasium import spaces

from ..simulator.generator import TRAIN_SEEDS, generate_track
from ..simulator.track import Track
from ..simulator.vehicle import Vehicle, VehicleParams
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
    ):
        super().__init__()
        if tracks is not None and seeds is not None:
            raise ValueError("tracksとseedsは同時に指定できません")
        self._fixed_tracks = list(tracks) if tracks is not None else None
        self._seeds = list(seeds) if seeds is not None else list(TRAIN_SEEDS)
        self._cache: dict[int, Track] = {}
        self.reward_config = reward_config or RewardConfig()
        self.vehicle = Vehicle(vehicle_params)
        self.dt = dt
        self.randomize_start = randomize_start
        self.render_mode = render_mode
        self.observation_space = spaces.Box(-1.0, 1.0, (OBS_DIM,), dtype=np.float32)
        self.action_space = spaces.Box(-1.0, 1.0, (2,), dtype=np.float32)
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
        self._prev_action = np.zeros(2, dtype=np.float32)
        self._max_steps = math.ceil(
            track.length / (MIN_SPEED_RATIO * self.vehicle.params.max_speed * self.dt)
        )
        self._trail = [pos.copy()]
        self._last_reward = 0.0
        self._lateral, self._track_heading = lateral, th
        obs = build_observation(track, self.vehicle, s, lateral, th)
        return obs, {"track_id": track.track_id}

    def step(self, action):
        track = self.track
        action = np.clip(np.asarray(action, dtype=np.float32), -1.0, 1.0)
        self.vehicle.step(action, self.dt)
        s, lateral, th, self._seg = track.project(self.vehicle.pos, hint=self._seg)
        ds = track.progress_delta(self._s, s)
        self._s = s
        self._progress += ds
        self._steps += 1
        self._lateral, self._track_heading = lateral, th

        half = track.half_width
        off_track = abs(lateral) > half
        if track.closed:
            finished = self._progress >= track.length
        else:
            finished = s >= track.length - track.spacing
        truncated = (not off_track) and (not finished) and self._steps >= self._max_steps

        vmax = self.vehicle.params.max_speed
        obs = build_observation(track, self.vehicle, s, lateral, th)
        du = float(np.linalg.norm(action - self._prev_action) / 2.0)
        reward = step_reward(
            self.reward_config,
            progress=ds / (vmax * self.dt),
            speed=self.vehicle.speed / vmax,
            lateral=lateral / half,
            heading=float(obs[1]),
            action_delta=du,
            off_track=off_track,
            finished=finished,
        )
        self._prev_action = action
        self._last_reward = reward
        self._trail.append(self.vehicle.pos.copy())
        info = {
            "lateral": lateral,
            "progress": self._progress,
            "off_track": off_track,
            "is_success": finished,
            "speed": self.vehicle.speed,
            "action_delta": du,
        }
        if finished:
            info["lap_time"] = self._steps * self.dt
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
