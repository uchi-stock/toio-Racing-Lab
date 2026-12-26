"""アウト・イン・アウトの理想ライン（#561）。

中心線からの横ずれの理想値（道幅の半分を1とした比、左が正）を、
後方・前方・さらに前方の符号つきの曲がり（ラジアン。左カーブが正）から決める。

- 入口（前方にカーブ、まだ曲がっていない）: 外側（曲がりと反対側）
- 頂点（いま曲がっている）: 内側（曲がりと同じ側）
- 出口（後方で曲がっていた）: 外側
- 直線: 中心（0）

曲がりの窓は、呼び出し側がそろえる（既定は前後60ユニットずつ。``reward.INNER_LOOKAHEAD`` と同じ）。
"""

from __future__ import annotations

import math

LINE_OFFSET_MAX = 0.8  # 理想ラインの横ずれの上限（比）。境界（1.0）には寄せ切らず、余裕を残す
LINE_BEND_SCALE = 0.5  # [rad] 曲がりがこれくらいあると、理想ラインが上限近くまで寄る


def racing_line_offset(bend_behind: float, bend_near: float, bend_far: float) -> float:
    """理想ラインの横ずれ（-0.8〜0.8、左が正）。

    いまの曲がり（``bend_near``）は内側へ、前方の曲がり（``bend_far``）と
    後方の曲がり（``bend_behind``）は外側へ寄せる。S字では打ち消し合う。
    """
    raw = 1.5 * bend_near - 0.75 * bend_far - 0.75 * bend_behind
    return LINE_OFFSET_MAX * math.tanh(raw / LINE_BEND_SCALE)
