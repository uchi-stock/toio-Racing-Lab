"""利用記録（誰が使ったか）。サーバー側の非公開のログへ、1行のJSONで書く（#273）。

Lambdaの標準出力は、CloudWatch Logsへ入る（利用者には返らない・リポジトリにも入らない）。
残すのは、ログインのときの、識別子（user_id）・アカウント名・メールアドレス。
以降の利用（学習の依頼など）は、user_id だけを書く。名前・メールは、ログインの記録から引く。
同じ名前・メールは、``UserTable`` にも残す（``users.py``。#686）。
写真は、サーバーへ保存しない・記録しない。
"""

from __future__ import annotations

import json
import sys
import time
import unicodedata
from collections.abc import Callable

UsageLog = Callable[..., None]


def clean_text(value) -> str:
    """ログ・利用者の記録へ書く文字列。文字以外・長すぎるもの・改行・制御文字は、落とす（ログの行を崩させない）。"""
    if not isinstance(value, str):
        return ""
    joined = " ".join(value.split())  # 改行・タブは、空白1つにする
    return "".join(c for c in joined if unicodedata.category(c) != "Cc")[:200]


def log_usage(event: str, user_id: str, *, out=None, now: float | None = None, **fields) -> None:
    """利用記録を、1行のJSONで書く。値は、文字列だけを、整えて書く。"""
    record = {"event": event, "user_id": clean_text(user_id), "at": int(time.time() if now is None else now)}
    for key, value in fields.items():
        text = clean_text(value)
        if text:
            record[key] = text
    print(json.dumps(record, ensure_ascii=False), file=out or sys.stdout, flush=True)
