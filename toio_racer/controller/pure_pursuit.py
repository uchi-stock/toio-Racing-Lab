"""Pure Pursuit制御。

コース上の少し先の目標点を追いかける従来方式。強化学習の比較基準（ベースライン）に使う。
"""

from __future__ import annotations

import itertools

import numpy as np

from ..simulator.racing_line import racing_line_offset
from ..simulator.track import Track, wrap_angle
from ..simulator.vehicle import VehicleParams


# PPOが先読み距離を決める操作モード（``lookahead``。#171 Phase 2）の設定。
LOOKAHEAD_RANGE = (8.0, 60.0)  # PPOが選べる先読み距離の上下限。異常な値でも、この範囲に収める
# PPOが、先読み距離に加えて、目標速度も決める操作モード（``lookahead_speed``。#171 Phase 3b）の設定。
TARGET_SPEED_RANGE = (0.2, 1.0)  # PPOが選べる目標速度（対最大速度）。0.2未満は、止まりかけて、学習を妨げる
# 目標速度は、ルール（Phase 3a）のまま。学習するのは、先読みだけ（lookahead）。旋回の限界のある車（v7。#184）で、細い道（富士・教習所）を、コースアウトせず走れる設定（evaluate.ADAPTIVE_NARROW と同じ）
LOOKAHEAD_SPEED = {"speed_ratio": 1.0, "curve_slowdown": 15.0, "brake_window": 0.0}


class PurePursuit:
    def __init__(
        self,
        track: Track,
        params: VehicleParams | None = None,
        *,
        lookahead_min: float = 30.0,
        lookahead_gain: float = 0.14,
        speed_ratio: float = 0.7,
        curve_slowdown: float = 40.0,
        line_strength: float = 0.0,
    ):
        self.track = track
        self.params = params or VehicleParams()
        self.lookahead_min = lookahead_min
        self.lookahead_gain = lookahead_gain
        self.speed_ratio = speed_ratio
        self.curve_slowdown = curve_slowdown
        # アウト・イン・アウトの強さ（#561）。0なら中心線上の点を追う（従来どおり）。
        # 上げるほど、目標点が理想ライン（入口で外・頂点で内・出口で外）上へずれる
        self.line_strength = float(min(max(line_strength, 0.0), 1.0))
        self._seg: int | None = None

    def _target(self, s: float, ld: float) -> np.ndarray:
        """弧長 ``s + ld`` の目標点。``line_strength`` の分だけ、理想ライン側へずらす（#561）。"""
        st = s + ld
        target = self.track.points_at(st)[0]
        if self.line_strength <= 0:
            return target
        window = 60.0  # 曲がりを見る窓（reward.INNER_LOOKAHEAD と同じ）
        offset = racing_line_offset(
            self.track.signed_bend_ahead(st - window, window),
            self.track.signed_bend_ahead(st, window),
            self.track.signed_bend_ahead(st + window, window),
        )
        heading = self.track.heading_at(st)
        normal = np.array([-np.sin(heading), np.cos(heading)])  # 左が正（lateral と同じ向き）
        return target + normal * (self.line_strength * offset * self.track.half_width)

    def reset(self) -> None:
        self._seg = None

    def relocate(self) -> None:
        """位置が飛んだとき（コースアウトからの再開）に、中心線の探索の手がかりを捨てる。"""
        self._seg = None

    def plan(self, x: float, y: float, theta: float, speed: float) -> tuple[float, float, float]:
        """目標の速さ ``v``、曲率 ``kappa``、目標点への角度 ``alpha`` を返す。"""
        pos = np.array([x, y])
        s, _, _, self._seg = self.track.project(pos, hint=self._seg)
        ld = max(self.lookahead_min, self.lookahead_gain * abs(speed))
        target = self._target(s, ld)
        dx, dy = target - pos
        dist = max(float(np.hypot(dx, dy)), 1e-6)
        alpha = float(wrap_angle(np.arctan2(dy, dx) - theta))
        kappa = 2.0 * np.sin(alpha) / dist
        v = self.params.max_speed * self.speed_ratio / (1.0 + self.curve_slowdown * abs(kappa))
        if abs(alpha) > np.pi / 2:  # 目標が後ろ側: ほぼ旋回だけする
            v *= 0.2
        return v, float(kappa), alpha

    def action(self, x: float, y: float, theta: float, speed: float) -> np.ndarray:
        """現在の位置・向き・速度から ``[left, right]``（各-1.0〜1.0）を返す。"""
        v, kappa, _ = self.plan(x, y, theta, speed)
        w = v * kappa
        half = w * self.params.wheel_base / 2.0
        v_l, v_r = v - half, v + half
        scale = max(abs(v_l), abs(v_r)) / self.params.max_speed
        if scale > 1.0:
            v_l, v_r = v_l / scale, v_r / scale
        return np.array([v_l, v_r]) / self.params.max_speed


class AdaptivePurePursuit(PurePursuit):
    """先読み距離を、速度と前方の曲がり具合に応じて、動的に変えるPure Pursuit（#171 Phase 1）。

    固定の先読みは、直線では短すぎて蛇行しやすく、急なカーブでは長すぎて内側を切りやすい。
    そこで、先読み距離を、次の規則で、毎ステップ決める。機械学習は使わない。

    ``ld = lookahead_min + (lookahead_max - lookahead_min) × 速さの項 × 直線の項``

    - 速さの項 = ``|速さ| / 最高速度``（速いほど遠くを見る。0〜1）
    - 直線の項 = ``1 / (1 + curve_gain × 前方の曲がり）``（先がカーブなら、近くを見る。0〜1）
    - 前方の曲がり = 「現在位置から ``bend_window`` 先まで」の、進む向きの変化（ラジアン）

    先読み距離は、必ず ``[lookahead_min, lookahead_max]`` に収まる（異常な速さ・曲がりでも、走行が破綻しない）。
    ``steering_gain`` は、旋回の強さ（曲率）にかける倍率。走行ごとの先読み距離と曲率は、``trace`` に記録する。

    目標速度（#171 Phase 3）: ``brake_window`` を指定すると、「いまの曲率」に加えて、「``brake_window`` 先までの平均の曲率」も
    見て、大きいほうで減速する（先のカーブの**手前**から減速し、直線では ``speed_ratio`` まで上げられる）。
    0（既定）なら、固定版と同じ式（いまの曲率だけ）。減速は、``curve_slowdown`` が強さ。
    """

    def __init__(
        self,
        track: Track,
        params: VehicleParams | None = None,
        *,
        lookahead_min: float = 30.0,
        lookahead_max: float = 60.0,
        curve_gain: float = 2.0,
        bend_window: float = 60.0,
        steering_gain: float = 1.0,
        speed_ratio: float = 0.7,
        curve_slowdown: float = 40.0,
        brake_window: float = 0.0,
        line_strength: float = 0.0,
    ):
        super().__init__(
            track, params, lookahead_min=lookahead_min, lookahead_gain=0.0, speed_ratio=speed_ratio,
            curve_slowdown=curve_slowdown, line_strength=line_strength,
        )
        if lookahead_max < lookahead_min:
            raise ValueError("lookahead_max は lookahead_min 以上にしてください")
        if brake_window < 0:
            raise ValueError("brake_window は 0 以上にしてください")
        self.brake_window = brake_window
        self.lookahead_max = lookahead_max
        self.curve_gain = curve_gain
        self.bend_window = bend_window
        self.steering_gain = steering_gain
        self.lookahead_override: float | None = None  # 指定すると、規則ではなく、この先読み距離を使う（PPOが決める。#171 Phase 2）
        self.speed_override: float | None = None  # 指定すると、規則ではなく、この目標速度（対最大速度）を使う（PPOが決める。#171 Phase 3b）
        self.trace: list[tuple[float, float, float]] = []  # (先読み距離, 前方の曲率, 速さ) を、plan() ごとに

    def reset(self) -> None:
        super().reset()
        self.trace = []

    def lookahead_for(self, speed: float, bend: float) -> float:
        """速さ ``speed`` と、前方の曲がり ``bend``（ラジアン）から、先読み距離を決める。"""
        speed_term = min(abs(speed) / self.params.max_speed, 1.0)
        straight_term = 1.0 / (1.0 + self.curve_gain * max(bend, 0.0))
        ld = self.lookahead_min + (self.lookahead_max - self.lookahead_min) * speed_term * straight_term
        return float(np.clip(ld, self.lookahead_min, self.lookahead_max))

    def rule_lookahead(self, x: float, y: float, speed: float) -> float:
        """規則（速さと前方の曲がり）で決まる先読み距離。走行の状態は、変えない。"""
        s, _, _, _ = self.track.project(np.array([x, y]), hint=self._seg)
        return self.lookahead_for(speed, self.track.bend_ahead(s, self.bend_window))

    def rule_values(self, x: float, y: float, theta: float, speed: float) -> tuple[float, float]:
        """規則が、いまの状態で選ぶ（先読み距離, 目標速度（対最大速度））。走行ログ（``trace``）は、変えない。

        規則の基準（``learning/evaluate.py``）と、残差の操作（``environment/racing_env.py``。#171 Phase 3c）が、同じ計算を使う。
        """
        ld = self.rule_lookahead(x, y, speed)
        self.lookahead_override, self.speed_override = ld, None
        n = len(self.trace)
        target, _, _ = self.plan(x, y, theta, speed)
        del self.trace[n:]  # 先読みの計算のために呼んだだけ。走行ログには、残さない
        return ld, target / self.params.max_speed

    def plan(self, x: float, y: float, theta: float, speed: float) -> tuple[float, float, float]:
        pos = np.array([x, y])
        s, _, _, self._seg = self.track.project(pos, hint=self._seg)
        bend = self.track.bend_ahead(s, self.bend_window)
        if self.lookahead_override is None:
            ld = self.lookahead_for(speed, bend)
        else:  # PPOが決めた先読み距離。上下限に収める
            ld = float(np.clip(self.lookahead_override, self.lookahead_min, self.lookahead_max))
        target = self._target(s, ld)
        dx, dy = target - pos
        dist = max(float(np.hypot(dx, dy)), 1e-6)
        alpha = float(wrap_angle(np.arctan2(dy, dx) - theta))
        kappa = 2.0 * np.sin(alpha) / dist * self.steering_gain
        slow = abs(kappa)
        if self.brake_window > 0:  # 先のカーブの手前から、減速する（平均の曲率 = 向きの変化 ÷ 距離）
            slow = max(slow, self.track.bend_ahead(s, self.brake_window) / self.brake_window)
        if self.speed_override is None:
            v = self.params.max_speed * self.speed_ratio / (1.0 + self.curve_slowdown * slow)
        else:  # PPOが決めた目標速度。範囲に収める
            lo, hi = TARGET_SPEED_RANGE
            v = self.params.max_speed * float(np.clip(self.speed_override, lo, hi))
        if abs(alpha) > np.pi / 2:
            v *= 0.2
        self.trace.append((round(ld, 1), round(bend / self.bend_window, 4), round(abs(speed), 1)))
        return v, float(kappa), alpha


class DiscretePurePursuit:
    """選択式の操作で動かす基準の制御（#67）。

    コース上の目標点を追いかける代わりに、用意された13種類の操作を、数手先まで試して選ぶ。
    各操作を実際の物理で先に動かし、「中心線に沿って進めた距離」から、
    「中心線からのずれ」と「コースとの向きのずれ」の罰を引いた点数が、いちばん高い操作を選ぶ。
    途中でコースアウトする操作は選ばない。

    1回の操作が粗い（前進・カーブは0.2秒）ので、連続値の計画を最も近い操作に丸める方式では、
    半径が小さく道幅の狭いコース（v5の富士・教習所）を回れなかった。先を試すと、回れる。
    """

    def __init__(
        self,
        track: Track,
        params: VehicleParams | None = None,
        action_set=None,
        *,
        depth: int = 2,
        lateral_weight: float = 0.5,
        heading_weight: float = 2.0,
    ):
        from ..environment.actions import ActionSet

        self.track = track
        self.params = params or VehicleParams()
        self.action_set = action_set or ActionSet()
        self.depth = depth
        self.lateral_weight = lateral_weight
        self.heading_weight = heading_weight
        p = self.params
        # 各操作を、（左の速さ, 右の速さ, 小ステップ数）にしておく。並びは actions.py と同じ
        self._ops = [
            (a.left * p.max_speed, a.right * p.max_speed, a.steps)
            for a in self.action_set.build(p.wheel_base, p.max_speed)
        ]
        self._sub_dt = self.action_set.sub_dt
        self._sequences = list(itertools.product(range(len(self._ops)), repeat=depth))

    def _roll(self, pose, op, seg):
        """操作 ``op`` を1回動かす。途中でコースアウトしたら ``None``。"""
        x, y, th = pose
        vl, vr, n = self._ops[op]
        v, w, dt = (vl + vr) / 2.0, (vr - vl) / self.params.wheel_base, self._sub_dt
        half = self.track.half_width
        for _ in range(n):
            mid = th + w * dt / 2.0
            x += v * np.cos(mid) * dt
            y += v * np.sin(mid) * dt
            th = float(wrap_angle(th + w * dt))
            s, lat, heading, seg = self.track.project((x, y), seg, window=10)
            if abs(lat) > half:
                return None
        return (x, y, th), s, lat, heading, seg

    def action_index(self, x: float, y: float, theta: float, speed: float) -> int:
        track = self.track
        s0, _, _, seg0 = track.project((x, y))
        best_score, best_first = -np.inf, 0
        for seq in self._sequences:
            pose, seg, last, ok = (x, y, theta), seg0, None, True
            for op in seq:
                r = self._roll(pose, op, seg)
                if r is None:
                    ok = False
                    break
                pose, _, _, _, seg = r
                last = r
            if not ok:
                score = -1e6
            else:
                (_, _, th), s1, lat, heading, _ = last
                head_err = abs(float(wrap_angle(heading - th)))
                score = (
                    track.progress_delta(s0, s1)
                    - self.lateral_weight * abs(lat)
                    - self.heading_weight * head_err * self.params.wheel_base / 4.0
                )
            if score > best_score:
                best_score, best_first = score, seq[0]
        return best_first


# --- 規則（先読みを動的に変えるPure Pursuit）の設定。評価の基準（learning/evaluate.py）と、残差の操作（environment。#171 Phase 3c）が、同じ値を使う ---
NARROW_ROAD = 24.0  # これより狭い道（v5の富士・教習所）では、連続値のPure Pursuitの先読みを短く、曲がりでの減速を弱くする
NARROW_PP = {"lookahead_min": 8.0, "speed_ratio": 0.7, "curve_slowdown": 5.0}

# 先読みを動的に変えるPure Pursuitの設定（#171）。広い道・狭い道で、固定版と同じ土台（先読みの下限・速さ・曲がりでの減速）に、
# 先読みの上限と、前方の曲がりへの反応、目標速度（#171 Phase 3）を足す。値は、固定コースの合計タイムが最も短かった組み合わせ（docs/adaptive-pure-pursuit.md に、試した範囲と結果）
# 目標速度: 最高速度まで上げ（speed_ratio=1.0）、いまの曲率での減速は弱く（curve_slowdown=5。固定版は40）、20ユニット先のカーブの手前から減速する
ADAPTIVE_WIDE = {"lookahead_max": 40.0, "curve_gain": 1.0, "bend_window": 60.0, "speed_ratio": 1.0, "curve_slowdown": 5.0, "brake_window": 20.0}
# 細い道（富士・教習所）は、旋回の限界（#184）があるので、v6までより強く減速し、先のカーブの手前の減速（brake_window）は、使わない。
# v7の固定コースで探索し（curve_slowdown 10〜30・brake_window 0〜40）、コースアウト0で最速・検証の細い道も速い組み合わせを選んだ（docs/adaptive-pure-pursuit.md）
ADAPTIVE_NARROW = {"lookahead_max": 40.0, "curve_gain": 0.5, "bend_window": 20.0, "speed_ratio": 1.0, "curve_slowdown": 15.0, "brake_window": 0.0}


def narrow_kwargs(track_width: float) -> dict:
    """連続値のPure Pursuitの設定。細い道では、先読みを短く、曲がりでの減速を弱くする。"""
    return dict(NARROW_PP) if track_width < NARROW_ROAD else {}


def rule_kwargs(track_width: float) -> dict:
    """規則（先読みを動的に変えるPure Pursuit）の設定。道幅（広い・細い）で、先読みの上限・曲がりへの反応・減速の強さが変わる。"""
    return {**narrow_kwargs(track_width), **(ADAPTIVE_NARROW if track_width < NARROW_ROAD else ADAPTIVE_WIDE)}
