"""1日の実行回数のカウンター。

日付の区切りは日本時間（0時）。回数はファイルに保存する（既定は ``~/.toio_racer/usage.json``、
環境変数 ``TOIO_USAGE_FILE`` で変更できる）。クラウドでは、DynamoDBの原子的なカウンターに置き換える（#4）。
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

JST = timezone(timedelta(hours=9))


class DailyLimitExceeded(RuntimeError):
    """1日の実行回数の上限に達した。"""


def default_path() -> Path:
    return Path(os.environ.get("TOIO_USAGE_FILE") or Path.home() / ".toio_racer" / "usage.json")


class UsageCounter:
    def __init__(
        self,
        limit: int,
        path: Path | None = None,
        now: Callable[[], datetime] | None = None,
        key: str = "training",
    ):
        self.limit = limit
        self.path = Path(path) if path else default_path()
        self._now = now or (lambda: datetime.now(JST))
        self.key = key

    def _today(self) -> str:
        return self._now().astimezone(JST).strftime("%Y-%m-%d")

    def _read(self) -> dict:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError, UnicodeDecodeError):
            return {}
        # 形の違う保存値（手編集・途中まで書かれた等）をそのまま使うと、
        # .getで例外になるか、負の回数で上限を超えて使えてしまう
        return data if isinstance(data, dict) else {}

    def count_today(self) -> int:
        per_key = self._read().get(self.key)
        if not isinstance(per_key, dict):
            return 0
        count = per_key.get(self._today(), 0)
        # boolはintのサブクラスなので除く。負・小数・文字列は0として扱う
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            return 0
        return count

    def remaining(self) -> int:
        return max(self.limit - self.count_today(), 0)

    def next_reset(self) -> datetime:
        now = self._now().astimezone(JST)
        return (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)

    def consume(self) -> int:
        """1回ぶん数える。上限に達していたら、数えずに例外を出す。戻り値は残り回数。"""
        used = self.count_today()
        if used >= self.limit:
            raise DailyLimitExceeded(
                f"今日の上限（{self.limit}回）に達しました。"
                f"次に使えるのは {self.next_reset():%Y-%m-%d %H:%M}（日本時間）です。"
            )
        data = self._read()
        # 古い日付は捨てて、ファイルが大きくならないようにする
        data[self.key] = {self._today(): used + 1}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data), encoding="utf-8")
        os.replace(tmp, self.path)
        return self.limit - (used + 1)
