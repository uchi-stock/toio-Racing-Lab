"""フラグと1日の上限のテスト。学習は実行しない（学習を呼ぶと拒否されることを確認する）。"""

import json
from datetime import datetime, timedelta

import pytest

from toio_racer import flags, guard
from toio_racer.usage import JST, DailyLimitExceeded, UsageCounter


@pytest.fixture
def flag_file(tmp_path):
    p = tmp_path / "flags.json"
    p.write_text(json.dumps({"flags": {"training": True, "x": True, "y": False}, "daily_training_limit": 2}))
    return p


def test_training_is_off_under_pytest_even_if_file_says_on(flag_file):
    assert json.loads(flag_file.read_text())["flags"]["training"] is True
    enabled, source = flags.resolve("training", flag_file)
    assert enabled is False and "テスト" in source


def test_other_flags_follow_the_file(flag_file):
    assert flags.resolve("x", flag_file) == (True, "flags.json")
    assert flags.resolve("y", flag_file) == (False, "flags.json")


def test_env_var_overrides(flag_file, monkeypatch):
    monkeypatch.setenv("TOIO_FLAG_TRAINING", "on")
    assert flags.resolve("training", flag_file) == (True, "環境変数")
    monkeypatch.setenv("TOIO_FLAG_X", "off")
    assert flags.resolve("x", flag_file) == (False, "環境変数")
    monkeypatch.setenv("TOIO_FLAG_Y", "maybe")
    with pytest.raises(ValueError):
        flags.resolve("y", flag_file)


def test_unknown_flag_is_rejected(flag_file):
    with pytest.raises(KeyError):
        flags.resolve("nope", flag_file)


def test_repo_flags_file_defines_expected_flags():
    data = json.loads(flags.PATH.read_text(encoding="utf-8"))
    assert {"training", "discrete_actions", "publish_results"} <= set(data["flags"])
    assert data["daily_training_limit"] > 0


def test_training_entry_point_is_refused_in_tests(tmp_path):
    from toio_racer.learning.train import train

    with pytest.raises(guard.TrainingNotAllowed) as e:
        train(timesteps=1, name="never", out_dir=str(tmp_path))
    assert "TOIO_FLAG_TRAINING" in str(e.value)
    assert not (tmp_path / "never").exists()  # 何も作られない


def test_counter_limits_per_day_and_resets_next_day(tmp_path):
    clock = {"now": datetime(2026, 12, 21, 23, 0, tzinfo=JST)}
    c = UsageCounter(2, tmp_path / "u.json", now=lambda: clock["now"])
    assert c.consume() == 1 and c.consume() == 0
    with pytest.raises(DailyLimitExceeded) as e:
        c.consume()
    assert "2026-12-22 00:00" in str(e.value)
    assert c.count_today() == 2  # 拒否された分は数えない
    clock["now"] += timedelta(hours=2)  # 日本時間で翌日
    assert c.remaining() == 2 and c.consume() == 1


def test_counter_day_boundary_is_jst(tmp_path):
    utc_evening = datetime.fromisoformat("2026-12-21T14:59:00+00:00")  # 日本時間 23:59
    c = UsageCounter(1, tmp_path / "u.json", now=lambda: utc_evening)
    c.consume()
    c2 = UsageCounter(1, tmp_path / "u.json", now=lambda: utc_evening + timedelta(minutes=2))  # 日本時間 0:01
    assert c2.remaining() == 1


def test_authorize_training_counts_only_when_enabled(tmp_path, monkeypatch):
    monkeypatch.setenv("TOIO_FLAG_TRAINING", "on")
    c = UsageCounter(1, tmp_path / "u.json")
    assert guard.authorize_training(c) == 0
    with pytest.raises(DailyLimitExceeded):
        guard.authorize_training(c)
    monkeypatch.setenv("TOIO_FLAG_TRAINING", "off")
    c2 = UsageCounter(5, tmp_path / "u2.json")
    with pytest.raises(guard.TrainingNotAllowed):
        guard.authorize_training(c2)
    assert c2.count_today() == 0


def test_discrete_actions_flag_off_blocks_discrete_env(monkeypatch):
    from toio_racer.environment.racing_env import RacingEnv

    monkeypatch.setenv("TOIO_FLAG_DISCRETE_ACTIONS", "off")
    with pytest.raises(RuntimeError):
        RacingEnv(seeds=[3], action_mode="discrete")
    RacingEnv(seeds=[3])  # 連続値は使える


def test_counter_ignores_broken_saved_values(tmp_path):
    path = tmp_path / "u.json"
    clock = {"now": datetime(2026, 12, 21, 12, 0, tzinfo=JST)}
    for broken in ('', '{}', '[]', '"x"', 'null', '-5', '{"other": {"2026-12-21": 1}}',  # 空・欠けたキー・形の違うJSON
                   '{"training": []}', '{"training": {}}', '{"training": null}', '{"training": -5}',
                   '{"training": {"2026-12-21": -5}}', '{"training": {"2026-12-21": null}}',
                   '{"training": {"2026-12-21": "1"}}', '{"training": {"2026-12-21": true}}'):
        path.write_text(broken, encoding="utf-8")
        c = UsageCounter(1, path, now=lambda: clock["now"])
        assert c.count_today() == 0, broken
        assert c.consume() == 0, broken  # 上限1回ぶんだけ数え、保存値も直る
        assert c.count_today() == 1, broken


def test_negative_saved_count_cannot_exceed_the_limit(tmp_path):
    path = tmp_path / "u.json"
    path.write_text('{"training": {"2026-12-21": -5}}', encoding="utf-8")
    c = UsageCounter(2, path, now=lambda: datetime(2026, 12, 21, 12, 0, tzinfo=JST))
    assert c.remaining() == 2  # 負のぶんだけ、残りが増えない
    assert c.consume() == 1 and c.consume() == 0
    with pytest.raises(DailyLimitExceeded):
        c.consume()
