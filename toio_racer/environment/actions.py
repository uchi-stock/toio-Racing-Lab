"""実機のtoioに合わせた、選択式の操作。

実機は、左右のモーターを細かく連続で指示するのではなく、決まった動きを選んで実行する。
ここでは次の13種類を用意する。1回の操作は、決まった時間だけ続く。

| 種類 | 内容 |
| --- | --- |
| 前進 | 3段階の速さ（既定は最大の14% / 26% / 39%）。0.2秒間、まっすぐ進む（約7 / 13 / 20ユニット。1回の前進は、20ユニットまで） |
| 旋回 | その場で左右に90度、または45度。0.2秒間（#76） |
| カーブ | 左右それぞれ3段階（ゆるい / ふつう / きつい）。0.2秒間、外側の車輪は最大の39%（外側は約20ユニット進む。1回あたりの角度は、約12° / 27° / 45°） |

1回の操作は0.2秒。1回の前進は、20ユニット（約28mm）までにした（#66）。以前（#20）は、最大約50ユニットだった。
数値は仮置き。実機の計測（#40）で決め直す。設定は ``ActionSet`` で変えられる。
旋回は、車輪間距離と所要時間から、ちょうど90度・45度になる車輪速度を計算する（モーター遅れが無い場合）。
番号は、前進（0〜2）・90度旋回（3・4）・カーブ（5〜10）・45度旋回（11・12）の順。以前の番号は、変えていない。
"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class DiscreteAction:
    name: str
    left: float  # 左車輪（-1.0〜1.0）
    right: float  # 右車輪（-1.0〜1.0）
    steps: int  # この操作が続く小ステップ数（1ステップ = ActionSet.sub_dt 秒）


@dataclass(frozen=True)
class ActionSet:
    forward_speeds: tuple[float, ...] = (0.14, 0.26, 0.39)  # 最大速度に対する比。0.39 → 1回に約20ユニット
    step_time: float = 0.2  # 前進・カーブ1回の長さ [s]
    turn_time: float = 0.2  # 旋回1回の長さ [s]
    small_turn_deg: float = 45.0  # 小さい旋回の角度（左右）。90度の旋回に加えて用意する（#76）
    curve_speed: float = 0.39  # カーブ中の外側の車輪の速さ（最大速度に対する比）
    curve_ratios: tuple[float, ...] = (0.8, 0.6, 0.4)  # 内側 / 外側。小さいほどきつい
    sub_dt: float = 0.025  # 物理計算の刻み [s]

    def build(self, wheel_base: float, max_speed: float) -> list[DiscreteAction]:
        n_step = round(self.step_time / self.sub_dt)
        n_turn = round(self.turn_time / self.sub_dt)

        def turn_speed(degrees: float) -> float:
            omega = math.radians(degrees) / (n_turn * self.sub_dt)
            return omega * wheel_base / 2.0 / max_speed

        turn = turn_speed(90.0)
        if turn > 1.0:
            raise ValueError("旋回時間が短すぎて、90度回れる車輪速度が最大速度を超えます")
        small = turn_speed(self.small_turn_deg)
        speed_names = ("遅い", "ふつう", "速い")
        actions = [
            DiscreteAction(f"前進（{speed_names[i]}）", s, s, n_step)
            for i, s in enumerate(self.forward_speeds)
        ]
        actions += [
            DiscreteAction("左に90度", -turn, turn, n_turn),
            DiscreteAction("右に90度", turn, -turn, n_turn),
        ]
        curve_names = ("ゆるい", "ふつう", "きつい")
        outer = self.curve_speed
        for side in ("左", "右"):
            for i, ratio in enumerate(self.curve_ratios):
                inner = outer * ratio
                left, right = (inner, outer) if side == "左" else (outer, inner)
                actions.append(DiscreteAction(f"{side}カーブ（{curve_names[i]}）", left, right, n_step))
        deg = f"{self.small_turn_deg:g}"
        actions += [
            DiscreteAction(f"左に{deg}度", -small, small, n_turn),
            DiscreteAction(f"右に{deg}度", small, -small, n_turn),
        ]
        return actions

    def curve_curvatures(self, wheel_base: float) -> list[float]:
        """カーブ（ゆるい→きつい）の曲率 [1/unit]。"""
        return [
            (1.0 - r) / (wheel_base / 2.0 * (1.0 + r)) for r in self.curve_ratios
        ]
