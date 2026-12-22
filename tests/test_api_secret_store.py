"""署名鍵の保存（DynamoDB）のテスト。AWSには接続しない（偽のクライアントで確認）。"""

import pytest

from toio_racer.api.secret_store import get_or_create_secret


class _Conditional(Exception):
    pass


class FakeDynamo:
    """get_item / put_item（条件つき）だけを持つ、偽のDynamoDB。"""

    def __init__(self, race_value=None):
        self.items = {}
        self.puts = 0
        self.race_value = race_value  # 設定すると、最初の読み込みのあとに、別の起動が先に作ったことにする
        self.exceptions = type("E", (), {"ConditionalCheckFailedException": _Conditional})

    def get_item(self, TableName, Key, ConsistentRead):  # noqa: N803
        assert ConsistentRead is True  # 読み違えを防ぐ
        item = self.items.get(Key["pk"]["S"])
        return {"Item": item} if item else {}

    def put_item(self, TableName, Item, ConditionExpression):  # noqa: N803
        assert ConditionExpression == "attribute_not_exists(pk)"
        self.puts += 1
        if self.race_value is not None:
            self.items[Item["pk"]["S"]] = {"pk": Item["pk"], "value": {"S": self.race_value}}
            self.race_value = None
            raise _Conditional()
        if Item["pk"]["S"] in self.items:
            raise _Conditional()
        self.items[Item["pk"]["S"]] = Item


def test_creates_a_random_secret_once_and_reuses_it():
    db = FakeDynamo()
    first = get_or_create_secret("t", client=db, new_secret=lambda: "abc123")
    second = get_or_create_secret("t", client=db, new_secret=lambda: "never-used")
    assert first == second == "abc123" and db.puts == 1  # 2回目は、作らない


def test_default_secret_is_long_and_random():
    a = get_or_create_secret("t", client=FakeDynamo())
    b = get_or_create_secret("t", client=FakeDynamo())
    assert len(a) == 64 and a != b  # 256ビット


def test_when_another_instance_creates_it_first_we_use_that_one():
    db = FakeDynamo(race_value="winner")
    assert get_or_create_secret("t", client=db, new_secret=lambda: "loser") == "winner"  # 全ての起動が、同じ鍵になる


def test_a_failed_conditional_write_without_a_stored_value_is_not_hidden():
    db = FakeDynamo()

    def broken_put(**_):
        raise _Conditional()

    db.put_item = broken_put
    with pytest.raises(_Conditional):
        get_or_create_secret("t", client=db)
