"""ログイン後の自動確認のための、使い捨ての署名の鍵と、確認用の利用者のセッション券を作る（#54 段階2）。

確認専用の系統（infra/verify.yml）だけで使う。本番の鍵には、触れない。
鍵は、確認のたびに作って、確認が終われば捨てる。コード・リポジトリ・ログには、残さない。

使い方（CI。鍵と券は、標準出力に出さない）::

    python scripts/verify_session.py secret            # 新しい鍵（16進64文字）を、標準出力へ
    VERIFY_SESSION_SECRET=... python scripts/verify_session.py token   # その鍵で、確認用の利用者の券を、標準出力へ
"""

from __future__ import annotations

import os
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from toio_racer.api.auth import issue_session  # noqa: E402

VERIFY_USER_ID = "verify:bot"  # 確認用の利用者。個人情報なし。本番の利用者（google:...）とは、IDが重ならない
VERIFY_TTL_SECONDS = 15 * 60  # 確認が終われば捨てる鍵なので、券も短い


def new_secret() -> str:
    return secrets.token_hex(32)


def make_token(secret: str, *, now: float | None = None) -> tuple[str, int]:
    """確認用の利用者のセッション券（HS256）。戻り値は（券, 有効期限のUNIX秒）。"""
    if len(secret) < 32:
        raise ValueError("署名の鍵が短すぎます")
    return issue_session(VERIFY_USER_ID, secret, ttl=VERIFY_TTL_SECONDS, now=now)


def main(argv: list[str]) -> int:
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "secret":
        print(new_secret())
        return 0
    if cmd == "token":
        secret = os.environ.get("VERIFY_SESSION_SECRET", "")
        if not secret:
            print("VERIFY_SESSION_SECRET がありません", file=sys.stderr)
            return 2
        token, _ = make_token(secret)
        print(token)
        return 0
    print("使い方: verify_session.py secret | token", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
