"""学習画面の選択肢の解説（#334）。サーバーが画面へ渡す選択肢の全てに、解説があること。

学習の量だけは量ごとの解説を置かず、統合した1つをタイトル右側のℹ️に出す（#441）。
そのため、ここでは対象にしない。
"""

import re
from pathlib import Path

import pytest

from toio_racer.jobs.runner import ACTION_MODES, REACTIONS

TS = Path(__file__).resolve().parents[1] / "frontend" / "src" / "lib" / "trainingHelp.ts"


def _help_keys(name: str) -> set[str]:
    body = re.search(rf"export const {name}: ChoiceHelp = \{{\n(.*?)\n\}}", TS.read_text(encoding="utf-8"), re.DOTALL)
    assert body, name
    return set(re.findall(r"^  (\w+): \[", body[1], re.MULTILINE))


@pytest.mark.parametrize("name, choices", [("ACTION_HELP", ACTION_MODES), ("REACTION_HELP", REACTIONS)])
def test_every_choice_has_a_help_text(name, choices):
    assert _help_keys(name) == set(choices)
