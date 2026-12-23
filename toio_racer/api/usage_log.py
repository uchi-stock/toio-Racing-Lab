"""利用記録（誰が使ったか）。サーバー側の非公開のログへ、1行のJSONで書く（#273）。

Lambdaの標準出力は、CloudWatch Logsへ入る（利用者には返らない・リポジトリにも入らない）。
残すのは、ログインのときの、識別子（user_id）・アカウント名・メールアドレス。
以降の利用（学習の依頼など）は、user_id だけを書く。名前・メールは、ログインの記録から引く。
写真は、サーバーへ保存しない・記録しない。
"""

from __future__ import annotations

import json
import sys
import time
from collections.abc import Callable

UsageLog = Callable[..., None]


def _clean(value) -> str:
    """ログへ書く文字列。文字以外・長すぎるもの・改行は、落とす（ログの行を崩させない）。"""
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:200]


def log_usage(event: str, user_id: str, *, out=None, now: float | None = None, **fields) -> None:
    """利用記録を、1行のJSONで書く。値は、文字列だけを、整えて書く。"""
    record = {"event": event, "user_id": _clean(user_id), "at": int(time.time() if now is None else now)}
    for key, value in fields.items():
        text = _clean(value)
        if text:
            record[key] = text
    print(json.dumps(record, ensure_ascii=False), file=out or sys.stdout, flush=True)
