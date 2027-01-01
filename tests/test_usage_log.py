"""利用記録（誰が使ったか。#273）。サーバー側の非公開のログへ、1行のJSONで書く。

テストの値は、偽の値だけ（実在の名前・メールを、リポジトリに入れない）。
"""

import io
import json

from toio_racer.api.usage_log import log_usage


def _line(**kwargs):
    out = io.StringIO()
    log_usage(*kwargs.pop("args"), out=out, **kwargs)
    text = out.getvalue()
    assert text.endswith("\n") and text.count("\n") == 1  # 1行だけ
    return json.loads(text)


def test_login_record_has_user_name_and_email():
    rec = _line(args=("login", "google:1"), now=1000, name="Test User", email="test@example.invalid")
    assert rec == {"event": "login", "user_id": "google:1", "at": 1000, "name": "Test User", "email": "test@example.invalid"}


def test_non_text_and_empty_values_are_dropped():
    rec = _line(args=("login", "google:1"), now=1, name=None, email=123, status="")
    assert set(rec) == {"event", "user_id", "at"}


def test_newlines_and_long_values_cannot_break_the_log():
    rec = _line(args=("login", "google:1"), now=1, name="A\nB\r\nC" + "x" * 500)
    assert "\n" not in rec["name"] and len(rec["name"]) <= 200  # 行の偽造・巨大な行を、防ぐ


def test_usage_event_carries_only_the_user_id():
    rec = _line(args=("training_create", "google:1"), now=5, status="202")
    assert "name" not in rec and "email" not in rec  # 名前・メールは、ログインの記録から引く


def test_control_characters_are_removed():
    rec = _line(args=("login", "google:1"), now=1, name="A\x00B\x1b[31mC\x7f\tD")
    assert rec["name"] == "AB[31mC D"
