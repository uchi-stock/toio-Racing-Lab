"""運用監視のテンプレート（infra/monitoring.yml）の静的な確認（#231）。AWSには接続しない。

通知先のメールアドレスは、公開リポジトリに置かない。
GitHubのSecret（ALARM_EMAIL）から、NoEchoのパラメータで渡す形を、ここで守る。
"""

import re
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "infra" / "monitoring.yml"
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


class _Loader(yaml.SafeLoader):
    pass


def _tag(loader, suffix, node):  # !Ref / !Sub / !GetAtt / !Not / !Equals などを、そのまま値として読む
    if isinstance(node, yaml.ScalarNode):
        return {suffix: loader.construct_scalar(node)}
    if isinstance(node, yaml.SequenceNode):
        return {suffix: loader.construct_sequence(node)}
    return {suffix: loader.construct_mapping(node)}


_Loader.add_multi_constructor("!", _tag)


def _load(name):
    return yaml.load((ROOT / "infra" / name).read_text(encoding="utf-8"), Loader=_Loader)


@pytest.fixture(scope="module")
def template():
    return _load("monitoring.yml")


def test_has_the_expected_resources(template):
    types = {r["Type"] for r in template["Resources"].values()}
    assert types == {"AWS::SNS::Topic", "AWS::SNS::Subscription", "AWS::SNS::TopicPolicy",
                     "AWS::CloudWatch::Alarm", "AWS::Events::Rule"}


def test_email_comes_from_a_noecho_parameter_and_is_never_committed(template):
    param = template["Parameters"]["AlarmEmail"]
    assert param["NoEcho"] is True and param["Default"] == ""  # 未登録でも、デプロイ自体は止まらない
    endpoint = template["Resources"]["AlarmEmailSubscription"]["Properties"]["Endpoint"]
    assert endpoint == {"Ref": "AlarmEmail"}  # 実値を書かず、パラメータを参照する
    text = TEMPLATE.read_text(encoding="utf-8")
    assert not EMAIL.search(text)  # メールアドレスらしき文字列が無い
    assert not re.search(r"\b\d{12}\b", text)  # アカウントID
    assert not re.search(r"AKIA[0-9A-Z]{16}", text)  # アクセスキー


def test_everything_is_skipped_when_no_email_is_registered(template):
    # 条件は「AlarmEmailが空でない」。全リソースと全出力に付き、空なら通知の部分だけ作られない
    assert template["Conditions"]["HasAlarmEmail"] == {"Not": [{"Equals": [{"Ref": "AlarmEmail"}, ""]}]}
    for name, resource in template["Resources"].items():
        assert resource.get("Condition") == "HasAlarmEmail", name
    for name, output in template["Outputs"].items():
        assert output.get("Condition") == "HasAlarmEmail", name


def test_lambda_errors_alarm_watches_the_api_function(template):
    props = template["Resources"]["ApiErrorsAlarm"]["Properties"]
    assert (props["Namespace"], props["MetricName"]) == ("AWS/Lambda", "Errors")
    assert props["Threshold"] == 1 and props["ComparisonOperator"] == "GreaterThanOrEqualToThreshold"
    assert props["Statistic"] == "Sum" and props["EvaluationPeriods"] == 1
    assert props["TreatMissingData"] == "notBreaching"  # 呼ばれていない間は、異常にしない
    assert props["AlarmActions"] == [{"Ref": "AlarmTopic"}]
    # 監視する関数名が、APIのテンプレートの関数名と一致する（名前がずれると、黙って通知されない）
    api = _load("api.yml")["Resources"]["ApiFunction"]["Properties"]
    assert props["Dimensions"] == [{"Name": "FunctionName", "Value": api["FunctionName"]}]


def test_ecs_task_failure_rule_matches_nonzero_exit_on_the_train_cluster(template):
    props = template["Resources"]["EcsTaskFailureRule"]["Properties"]
    assert props["State"] == "ENABLED"
    pattern = props["EventPattern"]
    assert pattern["source"] == ["aws.ecs"] and pattern["detail-type"] == ["ECS Task State Change"]
    detail = pattern["detail"]
    assert detail["lastStatus"] == ["STOPPED"]
    assert detail["containers"]["exitCode"] == [{"anything-but": 0}]  # 正常終了（0）は通知しない
    # 対象クラスターが、土台のテンプレートのクラスター名と一致する
    cluster = _load("foundation.yml")["Resources"]["Cluster"]["Properties"]["ClusterName"]
    assert detail["clusterArn"][0]["Sub"].endswith(f"cluster/{cluster['Sub']}")
    target = props["Targets"][0]
    assert target["Arn"] == {"Ref": "AlarmTopic"}
    assert "exitCode" in target["InputTransformer"]["InputPathsMap"]  # 読める文で届く


def test_only_cloudwatch_and_eventbridge_in_this_account_can_publish(template):
    policy = template["Resources"]["AlarmTopicPolicy"]["Properties"]
    assert policy["Topics"] == [{"Ref": "AlarmTopic"}]
    (statement,) = policy["PolicyDocument"]["Statement"]
    assert statement["Effect"] == "Allow" and statement["Action"] == "sns:Publish"
    assert set(statement["Principal"]["Service"]) == {"cloudwatch.amazonaws.com", "events.amazonaws.com"}
    assert statement["Resource"] == {"Ref": "AlarmTopic"}
    assert statement["Condition"]["StringEquals"]["aws:SourceAccount"] == {"Ref": "AWS::AccountId"}


def test_docs_describe_the_secret_subscription_and_audit_condition():
    docs = (ROOT / "docs" / "aws-infra.md").read_text(encoding="utf-8")
    for word in ("infra/monitoring.yml", "ALARM_EMAIL", "NoEcho", "購読", "運用監視"):
        assert word in docs, word
