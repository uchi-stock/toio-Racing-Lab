"""利用者の記録（``UserTable``。#686）の、論理削除と匿名化。依頼を受けたときに、AWSの権限がある場所で動かす。

手順は ``docs/login.md``。Actionsのログは公開されるため、名前・メール・user_id は、出力しない。

使い方::

    python scripts/user_record.py delete --table toio-lab-users --user-id <user_id>     # 論理削除
    python scripts/user_record.py anonymize --table toio-lab-users --user-id <user_id>  # 匿名化（名前・メールを消す）
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from toio_racer.api.users import UserStore  # noqa: E402


def main(argv: list[str], *, client=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("action", choices=["delete", "anonymize"])
    p.add_argument("--table", required=True)
    p.add_argument("--user-id", required=True)
    args = p.parse_args(argv[1:])
    store = UserStore(args.table, client)
    done = (store.logical_delete if args.action == "delete" else store.anonymize)(args.user_id)
    if not done:
        print("対象の利用者の記録が、見つかりません（何も変えていません）")
        return 1
    print("論理削除の印を付けました" if args.action == "delete" else "匿名化しました")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
