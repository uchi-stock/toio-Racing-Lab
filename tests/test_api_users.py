"""利用者の記録（DynamoDBの ``UserTable``。#686）のテスト。AWSには接続しない（偽のクライアントを渡す）。

テストの値は、偽の値だけ（実在の名前・メールを、リポジトリに入れない）。
"""

import importlib.util
import json
import re
import sys
import types
from pathlib import Path

import pytest

from toio_racer.api.handler import Config, config_from_env, handle
from toio_racer.api.trainings import TrainingService
from toio_racer.api.users import UserStore, display_name
from toio_racer.jobs.model import TrainingJob
from toio_racer.jobs.store import LocalJobStore

ROOT = Path(__file__).resolve().parents[1]
SECRET = "test-secret-not-real"
USER_ID = "google:1234567890"
CLAIMS = {"sub": "1234567890", "email": "someone@example.invalid", "name": "テスト 太郎"}


class FakeUserDynamo:
    """DynamoDBの ``update_item`` だけの偽物。読み取り・削除の操作は、持たない（呼べば、失敗する）。

    本物が断る誤り（使っていない・足りない別名や値、予約語になりうる生の属性名）も、断る。
    """

    class exceptions:  # noqa: N801
        class ConditionalCheckFailedException(Exception):
            pass

    def __init__(self):
        self.items = {}

    def update_item(self, TableName, Key, UpdateExpression, ExpressionAttributeNames, ExpressionAttributeValues,
                    ConditionExpression=None):
        used = f"{UpdateExpression} {ConditionExpression or ''}"
        assert set(re.findall(r"#\w+", used)) == set(ExpressionAttributeNames)
        assert set(re.findall(r":\w+", used)) == set(ExpressionAttributeValues)
        names, values = ExpressionAttributeNames, ExpressionAttributeValues
        key = Key["user_id"]["S"]
        if ConditionExpression is not None:
            assert re.fullmatch(r"attribute_exists\(#\w+\)", ConditionExpression)
            if key not in self.items:
                raise self.exceptions.ConditionalCheckFailedException()
        item = dict(self.items.get(key) or {"user_id": Key["user_id"]})
        parts = re.split(r"\b(SET|ADD|REMOVE)\b", UpdateExpression)
        for verb, body in zip(parts[1::2], parts[2::2]):
            for clause in re.split(r",(?![^()]*\))", body):
                clause = clause.strip()
                if verb == "SET":
                    left, right = (x.strip() for x in clause.split("=", 1))
                    keep = re.fullmatch(r"if_not_exists\((#\w+),\s*(:\w+)\)", right)
                    if keep:
                        item[names[left]] = item.get(names[keep[1]], values[keep[2]])
                    else:
                        item[names[left]] = values[right]
                elif verb == "ADD":
                    left, right = clause.split()
                    old = int(item.get(names[left], {"N": "0"})["N"])
                    item[names[left]] = {"N": str(old + int(values[right]["N"]))}
                else:
                    item.pop(names[clause], None)
        self.items[key] = item

    def plain(self, user_id=USER_ID) -> dict:
        return {k: next(iter(v.values())) for k, v in self.items[user_id].items()}


class Clock:
    def __init__(self):
        self.value = "2027-01-01T00:00:00Z"

    def __call__(self):
        return self.value


def _store():
    db, clock = FakeUserDynamo(), Clock()
    return UserStore("users", db, now=clock), db, clock


def test_first_login_records_the_account():
    store, db, _ = _store()
    store.record_login(USER_ID, name="テスト 太郎", email="someone@example.invalid")
    assert db.plain() == {
        "user_id": USER_ID, "name": "テスト 太郎", "email": "someone@example.invalid",
        "first_login_at": "2027-01-01T00:00:00Z", "last_login_at": "2027-01-01T00:00:00Z", "login_count": "1",
    }


def test_second_login_keeps_the_first_time_and_updates_the_rest():
    store, db, clock = _store()
    store.record_login(USER_ID, name="テスト 太郎", email="old@example.invalid")
    clock.value = "2027-01-02T00:00:00Z"
    store.record_login(USER_ID, name="テスト 花子", email="new@example.invalid")
    rec = db.plain()
    assert rec["first_login_at"] == "2027-01-01T00:00:00Z" and rec["last_login_at"] == "2027-01-02T00:00:00Z"
    assert rec["login_count"] == "2" and rec["name"] == "テスト 花子" and rec["email"] == "new@example.invalid"
    assert len(db.items) == 1  # メールが変わっても、同じ利用者


def test_values_are_cleaned_before_they_are_stored():
    store, db, _ = _store()
    store.record_login(USER_ID, name="A\nB\r\nC\x00\x1bD" + "x" * 500, email=" a@example.invalid\n")
    rec = db.plain()
    assert rec["name"].startswith("A B CD") and len(rec["name"]) == 200
    assert rec["email"] == "a@example.invalid"


def test_missing_values_do_not_overwrite_what_is_already_stored():
    store, db, _ = _store()
    store.record_login(USER_ID, name="テスト 太郎", email="someone@example.invalid")
    store.record_login(USER_ID, name=None, email="")
    assert db.plain()["name"] == "テスト 太郎" and db.plain()["email"] == "someone@example.invalid"
    store.record_login("google:2")
    assert "name" not in db.plain("google:2") and "email" not in db.plain("google:2")


def test_logical_delete_keeps_the_account_and_the_next_login_restores_it():
    store, db, clock = _store()
    store.record_login(USER_ID, name="テスト 太郎", email="someone@example.invalid")
    clock.value = "2027-01-03T00:00:00Z"
    assert store.logical_delete(USER_ID) is True
    rec = db.plain()
    assert rec["deleted_at"] == "2027-01-03T00:00:00Z"
    assert rec["name"] == "テスト 太郎" and rec["email"] == "someone@example.invalid"
    assert display_name(rec) == "テスト 太郎"  # 論理削除では、名前は出る
    store.record_login(USER_ID, name="テスト 太郎", email="someone@example.invalid")
    assert "deleted_at" not in db.plain() and db.plain()["login_count"] == "2"


def test_anonymize_removes_name_and_email_but_keeps_the_user_and_the_trainings(tmp_path):
    store, db, clock = _store()
    jobs = LocalJobStore(tmp_path / "jobs")
    jobs.put(TrainingJob(training_id="t1", user_id=USER_ID, reward_config={}, training_config={}, track_set={},
                         created_at="2026-12-31T00:00:00Z"))
    store.record_login(USER_ID, name="テスト 太郎", email="someone@example.invalid")
    clock.value = "2027-01-04T00:00:00Z"
    assert store.anonymize(USER_ID) is True
    rec = db.plain()
    assert "name" not in rec and "email" not in rec and rec["anonymized_at"] == "2027-01-04T00:00:00Z"
    assert rec["user_id"] == USER_ID and rec["first_login_at"] == "2027-01-01T00:00:00Z"
    assert [j.training_id for j in jobs.list(user_id=USER_ID)] == ["t1"]  # 学習の記録は、残る
    assert display_name(rec) == "退会した利用者"

    store.record_login(USER_ID, name="テスト 花子", email="new@example.invalid")  # 再ログインは、あらためて保存する
    rec = db.plain()
    assert rec["name"] == "テスト 花子" and rec["email"] == "new@example.invalid" and "anonymized_at" not in rec
    assert display_name(rec) == "テスト 花子"


def test_delete_and_anonymize_never_create_a_record_for_an_unknown_user():
    store, db, _ = _store()
    assert store.logical_delete("google:typo") is False
    assert store.anonymize("google:typo") is False
    assert db.items == {}


@pytest.mark.parametrize("record, expected", [
    ({"name": "テスト 太郎"}, "テスト 太郎"),
    ({"name": "テスト 太郎", "anonymized_at": "2027-01-01T00:00:00Z"}, "退会した利用者"),
    ({}, "利用者"),
    (None, "利用者"),
])
def test_display_name(record, expected):
    assert display_name(record) == expected


def test_table_name_is_required():
    with pytest.raises(ValueError):
        UserStore("", FakeUserDynamo())


def test_client_is_created_only_when_needed_with_short_timeouts(monkeypatch):
    made = []

    def fake_client(service, config=None):
        made.append((service, config))
        return FakeUserDynamo()

    # CIには boto3 が無いので、偽のモジュールを差し込む（本番は、Lambdaの実行環境のものを使う）
    monkeypatch.setitem(sys.modules, "boto3", types.SimpleNamespace(client=fake_client))
    monkeypatch.setitem(sys.modules, "botocore", types.ModuleType("botocore"))
    monkeypatch.setitem(sys.modules, "botocore.config", types.SimpleNamespace(Config=lambda **kw: kw))
    store = UserStore("users")
    assert made == []
    store.record_login(USER_ID)
    store.record_login(USER_ID)
    assert len(made) == 1 and made[0][0] == "dynamodb"
    config = made[0][1]
    assert config["connect_timeout"] + config["read_timeout"] <= 5  # 応答が無くても、Lambdaの時間切れ（30秒）にしない


def test_config_uses_the_user_table_only_when_given():
    base = {"SESSION_SECRET": "local-secret", "GOOGLE_CLIENT_ID": "client-id"}
    assert config_from_env(base).users is None
    assert config_from_env({**base, "USER_TABLE": "my-users"}).users.table == "my-users"


# ---- ハンドラー ----
def _event(method, path, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return {"requestContext": {"http": {"method": method, "path": path}}, "rawPath": path, "headers": headers}


def _config(users, logs=None, trainings=None):
    logs = [] if logs is None else logs
    return Config(session_secret=SECRET, verify_google=lambda _: CLAIMS, users=users, trainings=trainings,
                  usage_log=lambda event, user_id, **f: logs.append((event, user_id, f)))


def test_login_writes_the_user_table():
    store, db, _ = _store()
    res = handle(_event("POST", "/auth/session", "google-token"), _config(store))
    assert res["statusCode"] == 200
    rec = db.plain()
    assert rec["name"] == "テスト 太郎" and rec["email"] == "someone@example.invalid" and rec["login_count"] == "1"


def test_login_succeeds_even_when_the_user_table_fails():
    class Broken:
        def update_item(self, **_):
            raise RuntimeError("テスト 太郎 someone@example.invalid")  # 例外の文は、ログへ出さない

    logs = []
    res = handle(_event("POST", "/auth/session", "google-token"), _config(UserStore("users", Broken()), logs))
    assert res["statusCode"] == 200 and json.loads(res["body"])["user_id"] == USER_ID
    failures = [entry for entry in logs if entry[0] == "user_record_failed"]
    assert failures == [("user_record_failed", USER_ID, {"error": "RuntimeError"})]  # user_idと、例外の種類だけ


def test_no_api_response_contains_the_email(tmp_path):
    store, _, _ = _store()
    jobs = LocalJobStore(tmp_path / "jobs")
    jobs.put(TrainingJob(training_id="t1", user_id=USER_ID, reward_config={}, training_config={}, track_set={},
                         created_at="2026-12-31T00:00:00Z"))
    config = _config(store, trainings=TrainingService(jobs, None))
    login = handle(_event("POST", "/auth/session", "google-token"), config)
    token = json.loads(login["body"])["session_token"]
    bodies = [login["body"]]
    for path in ("/me", "/trainings", "/trainings/t1", "/trainings/options"):
        res = handle(_event("GET", path, token), config)
        assert res["statusCode"] == 200, path
        bodies.append(res["body"])
    assert not any("someone@example.invalid" in b or "テスト 太郎" in b for b in bodies)


# ---- 削除・匿名化を実行するスクリプト ----
def _script():
    spec = importlib.util.spec_from_file_location("user_record", ROOT / "scripts" / "user_record.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("action, field", [("delete", "deleted_at"), ("anonymize", "anonymized_at")])
def test_script_updates_the_record_without_printing_any_value(action, field, capsys):
    store, db, _ = _store()
    store.record_login(USER_ID, name="テスト 太郎", email="someone@example.invalid")
    assert _script().main(["user_record.py", action, "--table", "users", "--user-id", USER_ID], client=db) == 0
    assert field in db.plain()
    out = "".join(capsys.readouterr())
    assert out and not any(v in out for v in ("テスト", "someone", "1234567890"))


def test_script_fails_for_an_unknown_user(capsys):
    db = FakeUserDynamo()
    assert _script().main(["user_record.py", "anonymize", "--table", "users", "--user-id", "google:typo"], client=db) == 1
    assert db.items == {} and "見つかりません" in capsys.readouterr().out
