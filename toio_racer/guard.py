"""学習の実行前の確認。フラグと、1日の実行回数の上限を確認する。

``python -m toio_racer.guard``  # フラグの状態と、今日の残り回数を表示する
"""

from __future__ import annotations

from . import flags
from .usage import DailyLimitExceeded, UsageCounter


class TrainingNotAllowed(RuntimeError):
    """学習の実行が、フラグで無効になっている。"""


def authorize_training(counter: UsageCounter | None = None) -> int:
    """学習を始めてよいか確認し、1回ぶん数える。戻り値は、今日の残り回数。

    無効、または上限に達しているときは例外を出す（学習は始まらない）。
    """
    enabled, source = flags.resolve("training")
    if not enabled:
        raise TrainingNotAllowed(
            f"学習の実行は無効です（{source}）。"
            "動かすときは、環境変数 TOIO_FLAG_TRAINING=on を明示的に指定してください。"
        )
    counter = counter or UsageCounter(flags.daily_training_limit())
    return counter.consume()


def main() -> None:
    flags.main()
    counter = UsageCounter(flags.daily_training_limit())
    print(f"今日の学習: {counter.count_today()}回実行（残り {counter.remaining()}回）")


if __name__ == "__main__":
    main()
