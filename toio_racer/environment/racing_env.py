"""Gymnasium環境。

- Observation: 13次元（``observation.py`` 参照）
- Action: 3つのモード
  - ``continuous``: ``[left_motor, right_motor]``、各-1.0〜1.0。制御周期は ``dt``（既定0.05秒）
  - ``discrete``: 実機に合わせた選択式の13種類（``actions.py`` 参照）。1回の操作は一定時間続く
  - ``lookahead``: Pure Pursuitの先読み距離だけを、PPOが決める（1次元・-1.0〜1.0。#171 Phase 2）。左右のモーターは、Pure Pursuitが計算する。
    観測は、13次元に「いまの先読み距離」「前方の曲がり」を足した15次元
  - ``lookahead_speed``: 先読み距離と、目標速度（対最大速度の0.2〜1.0）を、PPOが決める（2次元・各-1.0〜1.0。#171 Phase 3b）。
    観測は、``lookahead`` の15次元に「いまの目標速度」を足した16次元
  - ``lookahead_speed_residual``: 規則（先読みを動的に変えるPure Pursuit）の値からの**修正**を、PPOが決める（2次元・各-1.0〜1.0。#171 Phase 3c）。
    行動0＝規則そのもの。先読み距離に ``RESIDUAL_LOOKAHEAD`` 、目標速度に ``RESIDUAL_SPEED`` を、行動±1で足す。観測は、``lookahead_speed`` と同じ16次元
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
from ..controller.pure_pursuit import LOOKAHEAD_RANGE, LOOKAHEAD_SPEED, TARGET_SPEED_RANGE, AdaptivePurePursuit, rule_kwargs
from ..simulator.generator import TRAIN_SEEDS, CourseConditions, generate_track
from ..simulator.racing_line import racing_line_offset
from ..simulator.track import Track, wrap_angle
from ..simulator.vehicle import Vehicle, VehicleParams
from .actions import ActionSet
from .human_like import get as get_reaction
from .observation import OBS_DIM, build_observation
from .reward import INNER_LOOKAHEAD, RewardConfig, edge_closeness, inner_closeness, step_reward

MIN_SPEED_RATIO = 0.25  # この平均速度（対最大速度）で走れば制限時間内に完走できる
LOOKAHEAD_DELTA_PENALTY = 0.02  # 先読み距離の急な変化への減点（変化量 0〜2 の半分にかける。#171）
ACTION_MODES = ("continuous", "discrete", "lookahead", "lookahead_speed", "lookahead_speed_residual")
LOOKAHEAD_ACTION_MODES = ("lookahead", "lookahead_speed", "lookahead_speed_residual")
RESIDUAL_LOOKAHEAD = 12.0  # 残差の操作: 行動±1が、規則の先読み距離に足す量（ユニット。範囲8〜60のうち、約±23%）
RESIDUAL_SPEED = 0.25  # 残差の操作: 行動±1が、規則の目標速度（対最大速度）に足す量
LOOKAHEAD_BEND_NORM = math.pi / 2  # 前方の曲がりの正規化（これ以上の曲がりは、1に丸める）
SPIN_SHARE = 0.75  # コースアウトの停止時間のうち、その場でスピンする割合（残りは、中心線へ移動。#107）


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
        conditions: CourseConditions | None = None,
        offtrack_mode: str = "gameover",
        respawn_penalty: float = 2.0,
        max_respawns: int | None = None,
        time_limit_ratio: float = MIN_SPEED_RATIO,
    ):
        super().__init__()
        if tracks is not None and seeds is not None:
            raise ValueError("tracksとseedsは同時に指定できません")
        if offtrack_mode not in ("gameover", "respawn"):
            raise ValueError("offtrack_modeは gameover か respawn を指定してください")
        if action_mode not in ACTION_MODES:
            raise ValueError("action_modeは " + "・".join(ACTION_MODES) + " のどれかを指定してください")
        self._fixed_tracks = list(tracks) if tracks is not None else None
        self._seeds = list(seeds) if seeds is not None else list(TRAIN_SEEDS)
        self.skipped_seeds: list[int] = []  # コースを生成できず、使わなかったシード（#283）
        self._cache: dict[int, Track] = {}
        self.conditions = conditions.validate() if conditions is not None else None
        self.reward_config = reward_config or RewardConfig()
        self.vehicle = Vehicle(vehicle_params)
        self.dt = dt
        self.randomize_start = randomize_start
        self.render_mode = render_mode
        self.action_mode = action_mode
        self.discrete = action_mode == "discrete"
        self.lookahead = action_mode in LOOKAHEAD_ACTION_MODES  # 先読み距離を、PPOが決める（目標速度も決める版・規則からの修正を決める版を含む）
        self.speed_control = action_mode in ("lookahead_speed", "lookahead_speed_residual")  # 目標速度も、PPOが決める（#171 Phase 3b）
        self.residual = action_mode == "lookahead_speed_residual"  # 行動は、規則の値からの修正（0＝規則そのもの。#171 Phase 3c）
        if self.discrete and not flags.is_enabled("discrete_actions"):
            raise RuntimeError("選択式の操作（discrete_actions）は無効です")
        self.action_set = action_set or ActionSet()
        self.reaction = get_reaction(reaction)
        # コースアウト時の挙動。gameover=その場で終了（学習の既定）/ respawn=スピンして再開（競技向け）
        self.offtrack_mode = offtrack_mode
        self.respawn_penalty = respawn_penalty  # 再開までの停止時間 [s]（タイムに加算する）
        self.max_respawns = max_respawns  # 再開できる回数。超えたら終了。None=上限なし（既定。#134。終わるのは、完走か、制限時間のとき）
        # 制限時間を決める、最低の平均速度（対最大速度）。小さいほど、制限時間が長い。学習は既定（0.25）のまま、計測・再生は長くする（#82）
        if not 0.0 < time_limit_ratio <= 1.0:
            raise ValueError("time_limit_ratioは 0より大きく1以下で指定してください")
        self.time_limit_ratio = time_limit_ratio
        p = self.vehicle.params
        self.discrete_actions = self.action_set.build(p.wheel_base, p.max_speed) if self.discrete else []
        # 1ステップの刻み（再生用の記録の刻みでもある）。報酬の正規化に使う基準時間も同じ
        self.sub_dt = self.action_set.sub_dt if self.discrete else dt
        # 連続値の操作は、判断の間隔のあいだ同じ操作を続ける（制限なしは1ステップごとに判断する）
        self.repeat = 1 if self.discrete or reaction == "none" else max(1, round(self.reaction.decision_interval / dt))
        self._ref_time = self.action_set.step_time if self.discrete else dt * self.repeat
        n_extra = (2 if self.lookahead else 0) + (1 if self.speed_control else 0)
        self.observation_space = spaces.Box(-1.0, 1.0, (OBS_DIM + n_extra,), dtype=np.float32)
        if self.discrete:
            self.action_space = spaces.Discrete(len(self.discrete_actions))
        elif self.lookahead:
            self.action_space = spaces.Box(-1.0, 1.0, (2 if self.speed_control else 1,), dtype=np.float32)
        else:
            self.action_space = spaces.Box(-1.0, 1.0, (2,), dtype=np.float32)
        self._pp: AdaptivePurePursuit | None = None
        self._rule: AdaptivePurePursuit | None = None  # 残差の操作の、規則の値を出す役（走行は、_pp が受け持つ）
        self._ld_action = 0.0
        self._sp_action = 0.0
        self.track: Track | None = None
        self._renderer = None

    # --- コース選択 ---
    def _pick_track(self) -> Track:
        if self._fixed_tracks is not None:
            return self._fixed_tracks[int(self.np_random.integers(len(self._fixed_tracks)))]
        while True:
            seed = self._seeds[int(self.np_random.integers(len(self._seeds)))]
            if seed in self._cache:
                return self._cache[seed]
            try:
                self._cache[seed] = generate_track(seed, conditions=self.conditions)
            except RuntimeError:
                # 難しい条件（細い道・急カーブ）では、シードによっては、走れるコースが作れない。その学習の間は、そのシードを使わない（#283）
                self._seeds.remove(seed)
                self.skipped_seeds.append(seed)
                if not self._seeds:
                    raise
                continue
            return self._cache[seed]

    # --- 先読み距離を決める操作（lookahead。#171 Phase 2） ---
    def lookahead_for_action(self, a: float) -> float:
        """行動（-1〜1）を、先読み距離（上下限の範囲）に直す。NaN・範囲外は、範囲に収める。"""
        lo, hi = LOOKAHEAD_RANGE
        a = float(np.clip(np.nan_to_num(a, nan=0.0), -1.0, 1.0))
        return lo + (a + 1.0) / 2.0 * (hi - lo)

    def action_for_lookahead(self, ld: float) -> float:
        """先読み距離を、行動（-1〜1）に直す（``lookahead_for_action`` の逆）。"""
        lo, hi = LOOKAHEAD_RANGE
        return float(np.clip((ld - lo) / (hi - lo) * 2.0 - 1.0, -1.0, 1.0))

    def target_speed_for_action(self, a: float) -> float:
        """行動（-1〜1）を、目標速度（対最大速度。範囲に収める）に直す（lookahead_speed。#171 Phase 3b）。"""
        lo, hi = TARGET_SPEED_RANGE
        a = float(np.clip(np.nan_to_num(a, nan=0.0), -1.0, 1.0))
        return lo + (a + 1.0) / 2.0 * (hi - lo)

    def action_for_target_speed(self, ratio: float) -> float:
        """目標速度（対最大速度）を、行動（-1〜1）に直す（``target_speed_for_action`` の逆）。"""
        lo, hi = TARGET_SPEED_RANGE
        return float(np.clip((ratio - lo) / (hi - lo) * 2.0 - 1.0, -1.0, 1.0))

    @property
    def lookahead_trace(self) -> list[tuple[float, float, float]]:
        """走行ごとの（先読み距離・前方の曲率・速さ）。再生・分析用。lookahead モードのときだけ。"""
        return self._pp.trace if self._pp is not None else []

    def _with_extras(self, obs: np.ndarray, s: float) -> np.ndarray:
        """lookahead モードの観測: 13次元に、いまの先読み距離（-1〜1）と、前方の曲がり（0〜1）を足す。"""
        if not self.lookahead:
            return obs
        bend = self.track.bend_ahead(s, self._pp.bend_window) / LOOKAHEAD_BEND_NORM
        extra = [self._ld_action, min(max(bend, 0.0), 1.0)] + ([self._sp_action] if self.speed_control else [])
        return np.concatenate([obs, extra]).astype(np.float32)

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
        self._respawns = 0
        self._off_events = 0
        self._prev_cmd = np.zeros(2, dtype=np.float32)
        self._max_time = math.ceil(
            track.length / (self.time_limit_ratio * self.vehicle.params.max_speed * self.dt)
        ) * self.dt
        self._trail = [pos.copy()]
        self._poses = [self._pose()]
        self._last_reward = 0.0
        self._lateral, self._track_heading = lateral, th
        obs = build_observation(track, self.vehicle, s, lateral, th)
        # 反応の遅れがあるときは、過去の観測を覚えておく（遅れの分だけ前の観測を渡すため）
        self._obs_hist = [(0.0, obs)] if self.reaction.delay > 0 else []
        if self.lookahead:  # コースごとに、Pure Pursuitを作り直す。先読みは、中間（0）から始める
            lo, hi = LOOKAHEAD_RANGE
            self._pp = AdaptivePurePursuit(track, self.vehicle.params, lookahead_min=lo, lookahead_max=hi,
                                           line_strength=self.reward_config.racing_line, **LOOKAHEAD_SPEED)
            if self.residual:
                self._rule = AdaptivePurePursuit(track, self.vehicle.params, **rule_kwargs(track.width))
            self._ld_action = 0.0
            self._sp_action = 0.0
        return self._with_extras(obs, s), {"track_id": track.track_id}

    def _respawn(self, track: Track, s: float) -> None:
        """コースアウトした地点で、その場でスピンし、そのあと、最寄りの中心線の上へ移動して、前を向いて再開する（#107）。

        停止時間（respawn_penalty）のうち、前半（SPIN_SHARE）がスピン、後半が移動。合計は変わらず、タイムに加算する。
        再生用に、スピンと移動の様子も記録する。再開後の状態（中心線上・コースの向き・速度0）は、移動の仕方に関わらず同じ。
        """
        self._respawns += 1
        pos, heading = track.points_at(s)[0], track.heading_at(s)
        x0, y0, th0 = float(self.vehicle.x), float(self.vehicle.y), float(self.vehicle.theta)
        dth = float(wrap_angle(heading - th0))  # 向きは、近いほうへ回す
        n = max(1, round(self.respawn_penalty / self.sub_dt))
        n_spin = n if n < 2 else min(n - 1, max(1, round(n * SPIN_SHARE)))
        for k in range(1, n + 1):
            self._elapsed += self.sub_dt
            if k <= n_spin:  # その場で、1回転
                x, y, th = x0, y0, th0 + 2 * math.pi * k / n_spin
            else:  # 中心線の上へ、向きを合わせながら移動
                u = (k - n_spin) / (n - n_spin)
                x, y, th = x0 + (float(pos[0]) - x0) * u, y0 + (float(pos[1]) - y0) * u, th0 + dth * u
            self._poses.append([round(x, 2), round(y, 2), round(th, 3)])
            if self.reaction.delay > 0:
                self._obs_hist.append((self._elapsed, self._obs_hist[-1][1]))
        self.vehicle.reset(pos[0], pos[1], heading)
        self._max_time += self.respawn_penalty
        self._prev_cmd = np.zeros(2, dtype=np.float32)
        self._s = s
        self._trail.append(pos.copy())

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
        ld_delta = 0.0
        if self.lookahead:
            vec = np.clip(np.nan_to_num(np.asarray(action, dtype=np.float32).reshape(-1), nan=0.0), -1.0, 1.0)
            a = float(vec[0])
            ld_delta = abs(a - self._ld_action)
            self._ld_action = a
            v = self.vehicle
            rule_ld, rule_sp = self._rule.rule_values(v.x, v.y, v.theta, v.speed) if self.residual else (0.0, 0.0)
            # 残差の操作は、規則の値に足す（範囲に収める。記録にも、収めた値が残る）。それ以外は、行動を、そのまま値に直す
            self._pp.lookahead_override = (
                float(np.clip(rule_ld + RESIDUAL_LOOKAHEAD * a, *LOOKAHEAD_RANGE)) if self.residual else self.lookahead_for_action(a)
            )
            if self.speed_control:  # 目標速度も、PPOが決める（#171 Phase 3b）。足りない要素は、中間（0）
                sp = float(vec[1]) if vec.size > 1 else 0.0
                ld_delta += abs(sp - self._sp_action)  # 先読み距離と同じ、急な変化への減点に含める
                self._sp_action = sp
                self._pp.speed_override = (
                    float(np.clip(rule_sp + RESIDUAL_SPEED * sp, *TARGET_SPEED_RANGE)) if self.residual else self.target_speed_for_action(sp)
                )
            cmd = np.clip(self._pp.action(v.x, v.y, v.theta, v.speed), -1.0, 1.0).astype(np.float32)
            n = self.repeat
        elif self.discrete:
            act = self.discrete_actions[int(np.asarray(action).item())]
            cmd = np.array([act.left, act.right], dtype=np.float32)
            n = act.steps
        else:
            cmd = np.clip(np.asarray(action, dtype=np.float32), -1.0, 1.0)
            n = self.repeat
        half = track.half_width
        ds_total, spent, yaw = 0.0, 0.0, 0.0  # yaw: このステップで、向きを変えた量の合計（絶対値）
        off_track = finished = False
        respawned = 0
        for _ in range(n):
            theta_before = self.vehicle.theta
            self.vehicle.step(cmd, self.sub_dt)
            yaw += abs(float(wrap_angle(self.vehicle.theta - theta_before)))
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
            if off_track:
                self._off_events += 1
                if self.offtrack_mode == "respawn" and (self.max_respawns is None or self._respawns < self.max_respawns):
                    self._respawn(track, s)
                    respawned += 1
                    spent += self.respawn_penalty
                    off_track = False
                    lateral = 0.0
                    continue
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
        # 境界への近さ（#179）。コースアウトした／再開した直後（中心に戻った）は0。判定は車体の中心（コースアウトの判定と同じ基準）
        cfg = self.reward_config
        edge = 0.0 if off_track else edge_closeness(lateral / half, cfg.edge_start)
        inner = 0.0 if (off_track or edge == 0.0) else inner_closeness(
            lateral, half, track.signed_bend_ahead(s, INNER_LOOKAHEAD), cfg.edge_start)
        # 理想ラインの横ずれ（#561）。racing_line が0なら、報酬にも目標点にも効かない
        line_offset = racing_line_offset(
            track.signed_bend_ahead(s - INNER_LOOKAHEAD, INNER_LOOKAHEAD),
            track.signed_bend_ahead(s, INNER_LOOKAHEAD),
            track.signed_bend_ahead(s + INNER_LOOKAHEAD, INNER_LOOKAHEAD),
        ) if cfg.racing_line > 0 else 0.0
        reward = step_reward(
            self.reward_config,
            progress=ds_total / (vmax * self._ref_time),
            speed=self.vehicle.speed / vmax,
            lateral=lateral / half,
            heading=float(obs_now[1]),
            action_delta=du,
            off_track=off_track,
            finished=finished,
            time=(spent - respawned * self.respawn_penalty) / self._ref_time,  # 再開の停止時間は、別に引く
            turn=yaw / (math.pi / 2.0),  # 前に進まない旋回の減点に使う（#108）
            edge=edge,
            inner=inner,
            line_offset=line_offset,
        )
        # 再開した分だけ、停止した時間に比例して減点する（時間のロスで損をする。#88）。停止時間は、タイムにも加算済み
        reward -= self.reward_config.respawn_time_loss * self.respawn_penalty * respawned
        if self.lookahead:
            reward -= LOOKAHEAD_DELTA_PENALTY * ld_delta / (4.0 if self.speed_control else 2.0)  # 先読み距離（と目標速度）の急な変化に、小さな減点。決める項目の数で、割る（#171）
            if respawned:
                self._pp.relocate()  # 再開で、位置が飛んだ。中心線の探索の手がかりを捨てる
        self._prev_cmd = cmd
        self._last_reward = reward
        info = {
            "lateral": lateral,
            "progress": self._progress,
            "off_track": off_track,
            "is_success": finished,
            "speed": self.vehicle.speed,
            "action_delta": du,
            "edge_closeness": edge,
            "inner_closeness": inner,
            "racing_line_offset": line_offset,
            "elapsed": self._elapsed,
            "respawns": self._respawns,
            "off_track_events": self._off_events,
            "substeps": int(round(spent / self.sub_dt)),
        }
        if self.lookahead:
            info["lookahead"] = self._pp.lookahead_override
            if self.speed_control:
                info["target_speed"] = self._pp.speed_override
        if finished:
            info["lap_time"] = round(self._elapsed, 3)
        if self.render_mode == "human":
            self.render()
        return self._with_extras(obs, s), float(reward), bool(off_track or finished), bool(truncated), info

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
