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
    assert props["MemorySize"] <= 512 and props["Timeout"] <= 30  # 解説（#168）のLLM応答を待つ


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


# ---- 学習の依頼（#141） ----
def _training_statements(template):
    policies = {p["PolicyName"]: p["PolicyDocument"]["Statement"] for p in template["Resources"]["ApiRole"]["Properties"]["Policies"]}
    return policies["training-api"]


def test_training_policy_is_least_privilege(template):
    by_action = {}
    for st in _training_statements(template):
        actions = st["Action"] if isinstance(st["Action"], list) else [st["Action"]]
        for a in actions:
            by_action[a] = st
    assert set(by_action) == {"dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:Scan", "ecs:RunTask", "iam:PassRole", "s3:GetObject"}
    # ジョブのテーブルと、その索引だけ。消す・更新は、できない（結果の更新は、学習のコンテナの役目）
    resources = by_action["dynamodb:Query"]["Resource"]
    assert len(resources) == 2 and any("index/by-user" in r["Sub"] for r in resources) and all("${JobTable}" in r["Sub"] for r in resources)
    # 学習のタスクだけ、決まったクラスターで起動できる
    run = by_action["ecs:RunTask"]
    assert "${TaskFamily}:*" in run["Resource"]["Sub"] and "cluster/${ClusterName}" in run["Condition"]["ArnEquals"]["ecs:cluster"]["Sub"]
    # ロールの受け渡しは、2つのロールだけ。ECSのタスクへ渡すときだけ
    pas = by_action["iam:PassRole"]
    assert pas["Resource"] == [{"Ref": "ExecutionRoleArn"}, {"Ref": "TaskRoleArn"}]
    assert pas["Condition"]["StringEquals"]["iam:PassedToService"] == "ecs-tasks.amazonaws.com"
    # 結果の読み出しは、results/ 以下だけ（モデル・Lambdaの配布物は、読めない）
    assert by_action["s3:GetObject"]["Resource"]["Sub"].endswith("/results/*")
    assert not any(st.get("Resource") == "*" for st in _training_statements(template))


def test_training_task_security_group_accepts_no_inbound_traffic(template):
    sg = template["Resources"]["TaskSecurityGroup"]
    assert sg["Type"] == "AWS::EC2::SecurityGroup"
    assert "SecurityGroupIngress" not in sg["Properties"] and sg["Properties"]["VpcId"] == {"Ref": "VpcId"}


def test_training_start_is_off_by_default_and_lambda_gets_every_setting(template):
    assert template["Parameters"]["TrainingStart"]["Default"] == "off"
    env = template["Resources"]["ApiFunction"]["Properties"]["Environment"]["Variables"]
    handler = (ROOT / "toio_racer" / "api" / "handler.py").read_text(encoding="utf-8")
    for key in ("JOB_TABLE", "CLUSTER_NAME", "TASK_FAMILY", "SUBNET_IDS", "SECURITY_GROUP_IDS", "MODEL_BUCKET",
                "DAILY_LIMIT_PER_USER", "DAILY_LIMIT_ALL", "TRAINING_START"):
        assert key in env and f'"{key}"' in handler, key  # テンプレートが渡し、ハンドラーが読む
    assert env["SECURITY_GROUP_IDS"] == {"Ref": "TaskSecurityGroup"}


def test_deploy_workflow_passes_every_required_parameter_and_foundation_provides_the_outputs(template):
    workflow = (ROOT / ".github" / "workflows" / "aws-deploy.yml").read_text(encoding="utf-8")
    required = [name for name, p in template["Parameters"].items() if "Default" not in p]
    for name in required:
        assert f'"{name}=' in workflow, f"デプロイが、必須のパラメータ {name} を渡していません"
    foundation = yaml.load((ROOT / "infra" / "foundation.yml").read_text(encoding="utf-8"), Loader=_Loader)
    for output in ("JobTableName", "ClusterName", "TaskDefinitionFamily", "ExecutionRoleArn", "TaskRoleArn"):
        assert output in foundation["Outputs"] and f"$(out {output})" in workflow, output  # 土台が出力し、デプロイが読む
    assert "ModelBucketName" in foundation["Outputs"] and "ModelBucketName" in workflow


def test_deploy_keeps_the_training_switch_unless_changed_by_hand():
    """学習の起動（TrainingStart）は、自動のデプロイでは、今の設定を保つ。手動で on / off を選んだときだけ変える（#142）。"""
    wf = (ROOT / ".github/workflows/aws-deploy.yml").read_text(encoding="utf-8")
    assert "training_start:" in wf and "options: [keep," in wf and "default: keep" in wf
    assert "\"TrainingStart=$START\"" in wf
    assert "ParameterKey=='TrainingStart'" in wf  # 今の設定を読む
    assert "CURRENT=off" in wf  # 読めないとき（新規）は、off
    assert 'on|off) START="$TRAINING_START_INPUT"' in wf


def test_explanation_is_off_until_a_model_is_chosen_and_limits_match_the_decision(template):
    """解説（#168）: モデルIDが空の間は準備中。回数は利用者10回/日・全体50回/日。新しいAPI鍵は置かない。"""
    params = template["Parameters"]
    assert params["ExplanationModelId"]["Default"] == ""
    assert params["ExplanationDailyLimitPerUser"]["Default"] == 10
    assert params["ExplanationDailyLimitAll"]["Default"] == 50
    env = template["Resources"]["ApiFunction"]["Properties"]["Environment"]["Variables"]
    handler = (ROOT / "toio_racer" / "api" / "handler.py").read_text(encoding="utf-8")
    for key in ("EXPLANATION_MODEL_ID", "EXPLANATION_DAILY_LIMIT_PER_USER", "EXPLANATION_DAILY_LIMIT_ALL"):
        assert key in env and f'"{key}"' in handler, key
    assert not any("API_KEY" in k or "ANTHROPIC" in k for k in env)  # 鍵は登録しない（Bedrockを使う）
    policies = {p["PolicyName"]: p["PolicyDocument"]["Statement"]
                for p in template["Resources"]["ApiRole"]["Properties"]["Policies"]}
    statements = policies["explanation-bedrock"]
    assert len(statements) == 2 and all(s["Action"] == "bedrock:InvokeModel" for s in statements)  # 呼ぶだけ
    resources = [r["Sub"] for s in statements for r in s["Resource"]]
    assert all("bedrock" in r and not r.endswith(":*") for r in resources)


def test_explanation_can_use_the_japan_inference_profile_and_nothing_wider(template):
    """解説（#168）: 東京からは、日本の推論プロファイル（東京・大阪へ振り分け）で呼ぶ。

    大阪の権限が無いと、振り分けられた呼び出しが断られる。大阪は、日本のプロファイル経由に限る。
    """
    policies = {p["PolicyName"]: p["PolicyDocument"]["Statement"]
                for p in template["Resources"]["ApiRole"]["Properties"]["Policies"]}
    osaka = policies["explanation-bedrock"][1]
    assert [r["Sub"] for r in osaka["Resource"]] == [
        "arn:aws:bedrock:ap-northeast-3::foundation-model/anthropic.*"]
    assert osaka["Condition"]["StringLike"]["bedrock:InferenceProfileArn"] == {
        "Sub": "arn:aws:bedrock:${AWS::Region}:${AWS::AccountId}:inference-profile/jp.anthropic.*"}


# ---- 利用者の記録（#686） ----
def _foundation():
    return yaml.load((ROOT / "infra" / "foundation.yml").read_text(encoding="utf-8"), Loader=_Loader)


def test_user_table_is_retained_recoverable_encrypted_and_never_expires():
    table = _foundation()["Resources"]["UserTable"]
    assert table["DeletionPolicy"] == "Retain" and table["UpdateReplacePolicy"] == "Retain"
    props = table["Properties"]
    assert props["KeySchema"] == [{"AttributeName": "user_id", "KeyType": "HASH"}]
    assert props["PointInTimeRecoverySpecification"]["PointInTimeRecoveryEnabled"] is True
    assert props["SSESpecification"]["SSEEnabled"] is True
    assert "TimeToLiveSpecification" not in props


def test_lambda_can_only_write_the_user_table(template):
    policies = {p["PolicyName"]: p["PolicyDocument"]["Statement"]
                for p in template["Resources"]["ApiRole"]["Properties"]["Policies"]}
    statements = policies["user-table"]
    assert len(statements) == 1 and statements[0]["Action"] == "dynamodb:UpdateItem"  # 読めない・消せない
    assert statements[0]["Resource"]["Sub"].endswith(":table/${Prefix}-users")
    others = [st["Resource"] for name, sts in policies.items() if name != "user-table" for st in sts]
    assert "UserTable" not in str(others) and "-users" not in str(others)  # ほかの許可で、読めるようにしない
    env = template["Resources"]["ApiFunction"]["Properties"]["Environment"]["Variables"]
    name = _foundation()["Resources"]["UserTable"]["Properties"]["TableName"]
    assert env["USER_TABLE"] == name == {"Sub": "${Prefix}-users"}  # 土台が作る名前と、同じ
    assert _foundation()["Parameters"]["Prefix"]["Default"] == template["Parameters"]["Prefix"]["Default"]


def test_api_log_is_kept_forever_and_the_training_log_is_unchanged(template):
    assert template["Parameters"]["ApiLogRetentionDays"]["Default"] == 0
    assert "LogRetentionDays" not in template["Parameters"]  # 同じ名前だと、作成済みのスタックは、前の値（14）のまま
    assert template["Conditions"]["HasApiLogRetention"] == {"Not": [{"Equals": [{"Ref": "ApiLogRetentionDays"}, 0]}]}
    retention = template["Resources"]["ApiLogGroup"]["Properties"]["RetentionInDays"]
    assert retention == {"If": ["HasApiLogRetention", {"Ref": "ApiLogRetentionDays"}, {"Ref": "AWS::NoValue"}]}
    foundation = _foundation()
    assert foundation["Parameters"]["LogRetentionDays"]["Default"] == 14
    assert foundation["Resources"]["LogGroup"]["Properties"]["RetentionInDays"] == {"Ref": "LogRetentionDays"}
