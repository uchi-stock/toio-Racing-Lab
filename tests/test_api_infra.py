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


def test_has_the_expected_resources(template):
    types = {r["Type"] for r in template["Resources"].values()}
    assert {"AWS::SecretsManager::Secret", "AWS::Lambda::Function", "AWS::Lambda::Permission", "AWS::ApiGatewayV2::Api",
            "AWS::ApiGatewayV2::Route", "AWS::ApiGatewayV2::Stage", "AWS::IAM::Role"} <= types


def test_session_secret_is_generated_and_never_written_in_the_repo(template):
    res = template["Resources"]
    assert "GenerateSecretString" in res["SessionSecret"]["Properties"]  # ランダムに作る。値は、誰も知らない
    env = res["ApiFunction"]["Properties"]["Environment"]["Variables"]
    assert "SESSION_SECRET_ARN" in env and "SESSION_SECRET" not in env  # 鍵そのものを、環境変数に置かない
    assert not re.search(r"(?<!Generate)SecretString", TEMPLATE.read_text(encoding="utf-8"))  # 秘密の値を、直接書かない


def test_lambda_can_only_read_that_one_secret(template):
    statements = template["Resources"]["ApiRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    assert len(statements) == 1 and statements[0]["Action"] == "secretsmanager:GetSecretValue"
    assert statements[0]["Resource"] == {"Ref": "SessionSecret"}  # ほかの秘密は、読めない


def test_function_matches_the_code(template):
    props = template["Resources"]["ApiFunction"]["Properties"]
    assert props["Handler"] == "toio_racer.api.handler.lambda_handler"
    assert props["Runtime"].startswith("python3.")
    module = ROOT / "toio_racer" / "api" / "handler.py"
    assert "def lambda_handler" in module.read_text(encoding="utf-8")


def test_cors_allows_only_the_app_and_local_dev_with_the_authorization_header(template):
    cors = template["Resources"]["HttpApi"]["Properties"]["CorsConfiguration"]
    assert cors["AllowOrigins"][0] == {"Ref": "AllowedOrigin"} and "*" not in cors["AllowOrigins"]
    assert "authorization" in cors["AllowHeaders"]


def test_api_has_a_throttle_and_the_function_is_small(template):
    res = template["Resources"]
    limits = res["DefaultStage"]["Properties"]["DefaultRouteSettings"]
    assert limits["ThrottlingRateLimit"] <= 20 and limits["ThrottlingBurstLimit"] <= 50  # 費用・悪用の防止
    assert res["ApiFunction"]["Properties"]["MemorySize"] <= 512 and res["ApiFunction"]["Properties"]["Timeout"] <= 15


def test_no_account_id_or_key_is_written(template):
    text = TEMPLATE.read_text(encoding="utf-8")
    assert not re.search(r"\b\d{12}\b", text)  # アカウントID
    assert not re.search(r"AKIA[0-9A-Z]{16}", text)
    assert not re.search(r"[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com", text)  # クライアントIDは、パラメータで渡す
