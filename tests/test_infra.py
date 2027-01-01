"""AWSの土台（CloudFormation）のテンプレートの静的な確認（#4）。AWSには接続しない。"""

import re
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "infra" / "foundation.yml"


class _Loader(yaml.SafeLoader):
    pass


def _tag(loader, suffix, node):  # !Ref / !Sub / !GetAtt などを、そのまま値として読む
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
    assert {"AWS::S3::Bucket", "AWS::DynamoDB::Table", "AWS::ECR::Repository", "AWS::ECS::Cluster",
            "AWS::ECS::TaskDefinition", "AWS::IAM::Role"} <= types


def test_data_stores_are_retained_and_private(template):
    res = template["Resources"]
    for name in ("ModelBucket", "JobTable", "UserTable"):
        assert res[name]["DeletionPolicy"] == "Retain"  # スタックを消しても、データは消さない
    block = res["ModelBucket"]["Properties"]["PublicAccessBlockConfiguration"]
    assert all(block.values()) and len(block) == 4


def test_task_is_cpu_only_and_matches_the_design(template):
    props = template["Resources"]["TrainTaskDefinition"]["Properties"]
    assert (props["Cpu"], props["Memory"]) == ("1024", "2048")  # 1 vCPU・2GB。GPUなし
    assert props["RequiresCompatibilities"] == ["FARGATE"]
    cap = template["Resources"]["ClusterCapacity"]["Properties"]
    assert cap["DefaultCapacityProviderStrategy"][0]["CapacityProvider"] == "FARGATE_SPOT"  # Spot優先


def test_task_role_is_scoped_to_our_bucket_and_table(template):
    stmts = template["Resources"]["TaskRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    for s in stmts:
        assert s["Resource"] != "*"  # 全リソースへの許可は与えない


def test_no_account_id_or_secret_is_written_in_the_repo_files():
    text = TEMPLATE.read_text(encoding="utf-8") + (ROOT / ".github/workflows/aws-deploy.yml").read_text(encoding="utf-8")
    assert not re.search(r"(?<![\w-])\d{12}(?![\w-])", text)  # アカウントID（12桁）
    assert not re.search(r"AKIA[0-9A-Z]{16}", text)  # アクセスキー
    assert "secrets.AWS_ACCESS_KEY_ID" in text  # キーは、Secretsから参照する


@pytest.mark.parametrize("path", sorted((ROOT / ".github" / "workflows").glob("*.yml")), ids=lambda p: p.name)
def test_workflow_files_are_valid_yaml(path):
    """GitHub Actionsのworkflowが、YAMLとして読める（読めないと、ジョブが1つも起動せずに失敗する）。"""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert isinstance(data, dict) and "jobs" in data
