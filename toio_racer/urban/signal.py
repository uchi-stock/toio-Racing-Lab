"""信号機。青→黄→赤を、決まった周期でくり返す（#172）。"""

from __future__ import annotations

from dataclasses import dataclass

GREEN, YELLOW, RED = "G", "Y", "R"


@dataclass(frozen=True)
class TrafficSignal:
    """時刻から色が決まる信号機。確率は使わない（同じ時刻なら、いつも同じ色）。

    ``offset`` は、時刻0のとき、周期の何秒目か。周期の順は、青（green）→黄（yellow）→赤（red）。
    """

    green: float = 4.0
    yellow: float = 1.0
    red: float = 4.0
    offset: float = 0.0

    def __post_init__(self) -> None:
        if min(self.green, self.yellow, self.red) <= 0:
            raise ValueError("青・黄・赤の長さは、正の値にしてください")

    @property
    def cycle(self) -> float:
        return self.green + self.yellow + self.red

    def state_at(self, t: float) -> str:
        """時刻 ``t`` 秒の色。``"G"``（青）・``"Y"``（黄）・``"R"``（赤）。"""
        phase = (t + self.offset) % self.cycle
        if phase < self.green:
            return GREEN
        if phase < self.green + self.yellow:
            return YELLOW
        return RED
