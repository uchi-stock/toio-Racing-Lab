"""APIのテンプレート（infra/api.yml）の静的な確認（#55・#141）。AWSには接続しない。"""

import re
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "infra" / "api.yml"


class _Loader(yaml.SafeLoader):
    pass


def _tag(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        return {suffix: loader.construct_scalar(node)}
    if isinstance(node, yaml.SequenceNode):
        return {suffix: loader.construct_sequence(node)}
    return {suffix: loader.construct_mapping(node)}


_Loader.add_multi_constructor("!", _tag)


@pytest.fixture(scope="module")
def template():
    return yaml.load(TEMPLATE.read_text(encoding="utf-8"), Loader=_Loader)


def test_uses_only_services_the_deploy_user_can_use(template):
    """デプロイ用のAWSユーザーには、API Gateway・Secrets Manager・SSMの権限が無い（確認済み）。使わない。"""
    types = {r["Type"] for r in template["Resources"].values()}
    assert {"AWS::Lambda::Function", "AWS::Lambda::Url", "AWS::Lambda::Permission", "AWS::DynamoDB::Table", "AWS::IAM::Role"} <= types
    assert not any(t.startswith(("AWS::ApiGateway", "AWS::SecretsManager", "AWS::SSM")) for t in types)


def test_session_secret_lives_in_a_retained_dedicated_table_and_is_never_in_the_repo(template):
    res = template["Resources"]
    table = res["SecretTable"]
    assert table["DeletionPolicy"] == "Retain" and table["Properties"]["BillingMode"] == "PAY_PER_REQUEST"
    assert "TableName" not in table["Properties"]  # 名前を付けない（作り直しても、重ならない）
    env = res["ApiFunction"]["Properties"]["Environment"]["Variables"]
    assert env["SESSION_SECRET_TABLE"] == {"Ref": "SecretTable"} and "SESSION_SECRET" not in env  # 鍵そのものを、置かない


def test_lambda_can_only_read_and_create_the_one_secret_item(template):
    statements = template["Resources"]["ApiRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    assert len(statements) == 1
    assert set(statements[0]["Action"]) == {"dynamodb:GetItem", "dynamodb:PutItem"}  # 消す・一覧は、できない
    assert statements[0]["Resource"] == {"GetAtt": "SecretTable.Arn"}  # ほかのテーブルは、触れない


def test_function_matches_the_code(template):
    props = template["Resources"]["ApiFunction"]["Properties"]
    assert props["Handler"] == "toio_racer.api.handler.lambda_handler"
    assert props["Runtime"].startswith("python3.")
    assert "def lambda_handler" in (ROOT / "toio_racer" / "api" / "handler.py").read_text(encoding="utf-8")
    assert props["MemorySize"] <= 512 and props["Timeout"] <= 15


def test_function_url_cors_allows_only_the_app_and_local_dev(template):
    url = template["Resources"]["ApiUrl"]["Properties"]
    assert url["AuthType"] == "NONE"  # 認証は、アプリ自身が行う
    cors = url["Cors"]
    assert cors["AllowOrigins"][0] == {"Ref": "AllowedOrigin"} and "*" not in cors["AllowOrigins"]
    assert "authorization" in cors["AllowHeaders"]


def test_direct_invocation_is_limited_to_the_function_url(template):
    res = template["Resources"]
    assert res["UrlPermission"]["Properties"]["FunctionUrlAuthType"] == "NONE"
    assert res["UrlInvokePermission"]["Properties"]["InvokedViaFunctionUrl"] is True  # Lambdaを、直接呼ばせない


def test_no_account_id_or_key_is_written(template):
    text = TEMPLATE.read_text(encoding="utf-8")
    assert not re.search(r"\b\d{12}\b", text)  # アカウントID
    assert not re.search(r"AKIA[0-9A-Z]{16}", text)
    assert not re.search(r"[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com", text)  # クライアントIDは、パラメータで渡す
