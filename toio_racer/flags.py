"""機能フラグ。機能ごとに、有効・無効を切り替える。

既定値は ``flags.json`` で管理する。環境変数 ``TOIO_FLAG_<名前>`` で上書きできる
（``1`` / ``on`` / ``true`` で有効、``0`` / ``off`` / ``false`` で無効）。

``training``（学習の実行）は、自動テスト（pytest）とCI上では強制的に無効にする。
動かしたいときは、環境変数 ``TOIO_FLAG_TRAINING=on`` を明示的に指定する。
これにより、テストや検証で、意図せず学習が動いて費用がかさむことを防ぐ（#25・#27）。

``python -m toio_racer.flags``  # フラグの一覧と状態を表示する
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

PATH = Path(__file__).resolve().parents[1] / "flags.json"
# テストとCIでは、明示的に許可しない限り無効にするフラグ
OFF_IN_TEST_AND_CI = {"training"}
_ON = {"1", "on", "true", "yes"}
_OFF = {"0", "off", "false", "no"}


def _load(path: Path = PATH) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def in_test_or_ci() -> bool:
    return "pytest" in sys.modules or bool(os.environ.get("PYTEST_CURRENT_TEST")) or bool(
        os.environ.get("CI")
    )


def _env_override(name: str) -> bool | None:
    raw = os.environ.get(f"TOIO_FLAG_{name.upper()}")
    if raw is None:
        return None
    value = raw.strip().lower()
    if value in _ON:
        return True
    if value in _OFF:
        return False
    raise ValueError(f"TOIO_FLAG_{name.upper()} は on / off で指定してください: {raw!r}")


def resolve(name: str, path: Path = PATH) -> tuple[bool, str]:
    """フラグの状態と、その理由（どこで決まったか）を返す。"""
    defaults = _load(path)["flags"]
    if name not in defaults:
        raise KeyError(f"未定義のフラグです: {name}")
    override = _env_override(name)
    if override is not None:
        return override, "環境変数"
    if name in OFF_IN_TEST_AND_CI and in_test_or_ci():
        return False, "テスト・CI上のため無効"
    return bool(defaults[name]), "flags.json"


def is_enabled(name: str, path: Path = PATH) -> bool:
    return resolve(name, path)[0]


def daily_training_limit(path: Path = PATH) -> int:
    raw = os.environ.get("TOIO_DAILY_TRAINING_LIMIT")
    return int(raw) if raw is not None else int(_load(path)["daily_training_limit"])


def main() -> None:
    for name in _load()["flags"]:
        enabled, source = resolve(name)
        print(f"{name}: {'有効' if enabled else '無効'}（{source}）")
    print(f"daily_training_limit: {daily_training_limit()}回/日")


if __name__ == "__main__":
    main()
