"""報酬の重みの範囲（#170）。画面のスライダーと、サーバーの検査が、同じ範囲であること。"""

import re
from pathlib import Path

import pytest

from toio_racer.environment.reward import RewardConfig
from toio_racer.jobs.runner import REWARD_RANGES, JobRequestError, validate_request

TS = Path(__file__).resolve().parents[1] / "frontend" / "src" / "lib" / "training.ts"


def _ui_ranges() -> dict[str, tuple[float, float]]:
    text = TS.read_text(encoding="utf-8")
    return {m[0]: (float(m[1]), float(m[2])) for m in re.findall(r"key: '(\w+)'.*?min: ([\d.]+), max: ([\d.]+)", text)}


def test_ui_sliders_and_server_ranges_are_the_same():
    assert _ui_ranges() == REWARD_RANGES


def test_defaults_are_inside_the_ranges():
    d = RewardConfig()
    for key, (lo, hi) in REWARD_RANGES.items():
        assert lo <= getattr(d, key) <= hi, key


def test_values_inside_the_ranges_are_accepted():
    for key, (lo, hi) in REWARD_RANGES.items():
        validate_request({"mode": "quick"}, {key: lo}, None)
        validate_request({"mode": "quick"}, {key: hi}, None)


@pytest.mark.parametrize("bad", [-0.1, 99.0, float("nan"), float("inf"), True, "0.5", None])
def test_values_outside_the_ranges_are_rejected_with_a_reason(bad):
    with pytest.raises(JobRequestError) as e:
        validate_request({"mode": "quick"}, {"speed": bad}, None)
    assert "speed" in str(e.value) and "0〜1" in str(e.value)


def test_items_not_on_the_screen_are_not_limited():
    """コースアウトの減点などは、画面から変えない。範囲の検査の対象外（これまでどおり）。"""
    validate_request({"mode": "quick"}, {"off_track_penalty": -50.0}, None)
