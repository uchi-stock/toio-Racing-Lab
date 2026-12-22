"""AIの判断の速さを、人間に近づける設定（#29）。

- 判断の間隔: 次の判断までの時間。この間は同じ操作を続ける（連続値の操作に効く）
- 反応の遅れ: 見てから操作するまでの遅れ。古い観測で判断する

選択式の操作は、1回の操作が0.4〜0.5秒続くので、判断の間隔は操作の長さで決まる。反応の遅れだけが効く。
数値は仮置き。人間の反応時間は、0.2〜0.3秒程度とされる。
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Reaction:
    name: str
    label: str
    decision_interval: float  # 判断の間隔 [s]
    delay: float  # 反応の遅れ [s]


PRESETS = {
    "none": Reaction("none", "制限なし", 0.05, 0.0),
    "fast": Reaction("fast", "速い", 0.1, 0.1),
    "human": Reaction("human", "人間並み", 0.25, 0.3),
}


def get(name: str) -> Reaction:
    if name not in PRESETS:
        raise ValueError(f"反応速度は {', '.join(PRESETS)} のどれかを指定してください: {name!r}")
    return PRESETS[name]
