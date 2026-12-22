"""画面（学習結果の一覧）が持つ報酬の初期値が、Pythonの RewardConfig とずれていないかを見張る（#140）。"""

import re
from dataclasses import asdict
from pathlib import Path

from toio_racer.environment.reward import RewardConfig

TS = Path(__file__).resolve().parents[1] / "frontend" / "src" / "lib" / "runs.ts"


def _ts_defaults() -> dict[str, float]:
    text = TS.read_text(encoding="utf-8")
    block = re.search(r"export const DEFAULT_REWARD[^{]*\{(.*?)\n\}", text, re.S).group(1)
    return {k: float(v) for k, v in re.findall(r"(\w+):\s*(-?[\d.]+)", block)}


def test_default_reward_in_frontend_matches_python():
    assert _ts_defaults() == {k: float(v) for k, v in asdict(RewardConfig()).items()}


def test_every_reward_has_a_label():
    text = TS.read_text(encoding="utf-8")
    labels = re.search(r"export const REWARD_LABELS[^{]*\{(.*?)\n\}", text, re.S).group(1)
    assert set(re.findall(r"^\s*(\w+):", labels, re.M)) == set(asdict(RewardConfig()))


def test_benchmark_summary_has_respawns_per_course():
    import json

    idx = json.loads((Path(__file__).resolve().parents[1] / "app" / "results" / "index_v5.json").read_text(encoding="utf-8"))
    for run in idx["runs"]:
        assert set(run["summary"]["respawns"]) == set(run["summary"]["lap_times"]), run["id"]
