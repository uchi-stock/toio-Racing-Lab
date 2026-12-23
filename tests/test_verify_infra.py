"""確認専用の系統（infra/verify.yml・aws-verify-deploy.yml）の静的な確認（#54）。AWSには接続しない。"""

import re
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[1]
VERIFY = ROOT / "infra" / "verify.yml"
FOUNDATION = ROOT / "infra" / "foundation.yml"
API = ROOT / "infra" / "api.yml"
WORKFLOW = ROOT / ".github" / "workflows" / "aws-verify-deploy.yml"


class _Loader(yaml.SafeLoader):
    pass


def _tag(loader, suffix, node):  # !Ref / !Sub / !GetAtt などを、そのまま値として読む
    if isinstance(node, yaml.ScalarNode):
        return {suffix: loader.construct_scalar(node)}
    if isinstance(node, yaml.SequenceNode):
        return {suffix: loader.construct_sequence(node)}
    return {suffix: loader.construct_mapping(node)}


_Loader.add_multi_constructor("!", _tag)


def load(path: Path):
    return yaml.load(path.read_text(encoding="utf-8"), Loader=_Loader)


@pytest.fixture(scope="module")
def template():
    return load(VERIFY)


def test_has_its_own_data_stores_and_task(template):
    types = {r["Type"] for r in template["Resources"].values()}
    assert {"AWS::S3::Bucket", "AWS::DynamoDB::Table", "AWS::IAM::Role", "AWS::ECS::TaskDefinition", "AWS::Logs::LogGroup"} <= types
    assert "AWS::ECS::Cluster" not in types and "AWS::ECR::Repository" not in types  # クラスターとイメージは、本番のものを共用する


def test_names_cannot_collide_with_production(template):
    prod = load(FOUNDATION)
    assert template["Parameters"]["Prefix"]["Default"] != prod["Parameters"]["Prefix"]["Default"]
    assert template["Parameters"]["Prefix"]["Default"].startswith(prod["Parameters"]["Prefix"]["Default"] + "-")
    res = template["Resources"]
    assert res["VerifyJobTable"]["Properties"]["TableName"] == {"Sub": "${Prefix}-jobs"}
    assert res["TaskRole"]["Properties"]["RoleName"] == {"Sub": "${Prefix}-task"}
    assert res["TrainTaskDefinition"]["Properties"]["Family"] == {"Sub": "${Prefix}-train"}
    assert "BucketName" not in res["VerifyBucket"]["Properties"]  # 名前を付けない（世界で1つの名前が、重ならない）


def test_bucket_is_private_and_short_lived(template):
    props = template["Resources"]["VerifyBucket"]["Properties"]
    block = props["PublicAccessBlockConfiguration"]
    assert all(block.values()) and len(block) == 4
    rule = next(r for r in props["LifecycleConfiguration"]["Rules"] if r["Id"] == "expire-all")
    assert rule["Status"] == "Enabled" and rule["ExpirationInDays"] == {"Ref": "ResultRetentionDays"}
    assert template["Parameters"]["ResultRetentionDays"]["Default"] <= 7  # 確認用のデータは、長く残さない


def test_task_role_touches_only_verify_resources(template):
    policy = template["Resources"]["TaskRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    resources = []
    for st in policy:
        r = st["Resource"]
        resources.extend(r if isinstance(r, list) else [r])
    flat = repr(resources)
    assert "VerifyBucket" in flat and "VerifyJobTable" in flat
    assert "ModelBucket" not in flat and "JobTable'" not in flat.replace("VerifyJobTable", "")  # 本番のものは、参照しない
    assert not any(a in ("*", "dynamodb:*", "s3:*") for st in policy for a in st["Action"])


def test_task_definition_uses_verify_resources_and_the_shared_image(template):
    c = template["Resources"]["TrainTaskDefinition"]["Properties"]["ContainerDefinitions"][0]
    env = {e["Name"]: e["Value"] for e in c["Environment"]}
    assert env == {"MODEL_BUCKET": {"Ref": "VerifyBucket"}, "JOB_TABLE": {"Ref": "VerifyJobTable"}}
    assert "${TrainRepositoryName}" in c["Image"]["Sub"]  # 学習のイメージは、本番のものを、読むだけ


def test_no_account_ids_or_secrets_in_the_public_files():
    for path in (VERIFY, WORKFLOW):
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"\b\d{12}\b", text), f"{path.name} にアカウントIDらしき数字があります"
        assert not re.search(r"AKIA[0-9A-Z]{16}", text)


def test_workflow_deploys_the_verify_stacks_not_production():
    wf = load(WORKFLOW)
    text = WORKFLOW.read_text(encoding="utf-8")
    envs = {j["env"]["STACK"] for j in wf["jobs"].values()}
    assert envs == {"toio-lab-verify", "toio-lab-verify-api"}  # 本番のスタック名（toio-lab-api など）は、更新しない
    assert "toio-lab-api" not in text.replace("toio-lab-verify-api", "")
    assert wf["jobs"]["verify-api"]["needs"] == "verify-foundation"
    assert "SecretTable" not in text and "put-item" not in text  # 鍵は、ここでは扱わない（確認のたびに、使い捨てで作る）


def test_workflow_overrides_only_known_api_parameters_and_isolates_the_api():
    api_params = set(load(API)["Parameters"])
    text = WORKFLOW.read_text(encoding="utf-8")
    block = text[text.index("--template-file infra/api.yml"):]
    names = set(re.findall(r'"([A-Za-z]+)=', block.split("\n      - name:")[0]))
    assert names and names <= api_params, names - api_params
    assert '"Prefix=toio-lab-verify"' in block
    assert "CodeBucket=$BUCKET" in block and "JobTable=$(vout JobTableName)" in block  # 確認用のバケット・テーブルを渡す
    assert '"AllowedOrigin=http://localhost:4173"' in block  # 画面（本番のURL）からは、呼べない
    limits = dict(re.findall(r'"(DailyLimit\w+)=(\d+)"', block))
    assert int(limits["DailyLimitPerUser"]) <= 20 and int(limits["DailyLimitAll"]) <= 40  # 費用の上限を、小さく


def test_workflow_triggers_on_the_files_it_depends_on():
    wf = load(WORKFLOW)
    on = wf.get("on") or wf[True]
    paths = set(on["push"]["paths"])
    assert {"infra/verify.yml", "infra/api.yml", "toio_racer/api/**", ".github/workflows/aws-verify-deploy.yml"} <= paths
    assert "workflow_dispatch" in on
