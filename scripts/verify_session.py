"""ログイン後の自動確認のための、使い捨ての署名の鍵と、確認用の利用者のセッション券（#54 段階2）。

確認専用の系統（infra/verify.yml）だけで使う。本番の鍵には、触れない。
鍵は、確認のたびに作って、確認が終われば捨てる。
**鍵は、このプロセスの外へ出さない**（標準出力・ファイル・環境変数・コマンドの引数に、出さない）。
鍵を、確認用のテーブルへ直接書き、券だけを、ファイルへ書く。

使い方（CI）::

    python scripts/verify_session.py install --table <確認用の鍵のテーブル> --token-out <券を書くファイル>
    python scripts/verify_session.py remove --table <確認用の鍵のテーブル>
"""

from __future__ import annotations

import argparse
import os
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from toio_racer.api.auth import issue_session  # noqa: E402
from toio_racer.api.secret_store import ITEM_KEY  # noqa: E402

VERIFY_USER_ID = "verify:bot"  # 確認用の利用者。個人情報なし。本番の利用者（google:...）とは、IDが重ならない
VERIFY_TTL_SECONDS = 15 * 60  # 確認が終われば捨てる鍵なので、券も短い
MIN_KEY_LENGTH = 32


def make_token(key: str, *, now: float | None = None) -> tuple[str, int]:
    """確認用の利用者のセッション券（HS256）。戻り値は（券, 有効期限のUNIX秒）。"""
    if len(key) < MIN_KEY_LENGTH:
        raise ValueError("署名の鍵が短すぎます")
    return issue_session(VERIFY_USER_ID, key, ttl=VERIFY_TTL_SECONDS, now=now)


def _write_private(path: str, text: str) -> None:
    """本人だけが読める権限（0600）で書く。"""
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)


def _client(client=None):
    if client is not None:
        return client
    import boto3  # noqa: PLC0415  CIで、使うときだけ読み込む

    return boto3.client("dynamodb")


def install(table: str, token_out: str, *, client=None, now: float | None = None) -> int:
    """新しい鍵を作り、確認用のテーブルへ書き、その鍵で作った券を、ファイルへ書く。鍵は、外へ出さない。"""
    key = secrets.token_hex(32)
    _client(client).put_item(TableName=table, Item={"pk": {"S": ITEM_KEY}, "value": {"S": key}})
    token, _ = make_token(key, now=now)
    _write_private(token_out, token)
    return 0


def remove(table: str, *, client=None) -> int:
    """確認用のテーブルの鍵を、消す（確認が終われば、捨てる）。"""
    _client(client).delete_item(TableName=table, Key={"pk": {"S": ITEM_KEY}})
    return 0


def main(argv: list[str]) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("install", help="鍵を作って書き、券をファイルへ書く")
    a.add_argument("--table", required=True)
    a.add_argument("--token-out", required=True)
    r = sub.add_parser("remove", help="鍵を消す")
    r.add_argument("--table", required=True)
    args = p.parse_args(argv[1:])
    return install(args.table, args.token_out) if args.cmd == "install" else remove(args.table)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
