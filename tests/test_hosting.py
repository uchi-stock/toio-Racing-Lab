"""画面の配信（S3 + CloudFront）のテンプレートの静的な確認（#50）。AWSには接続しない。"""

from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "infra" / "hosting.yml"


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


def test_has_bucket_oac_distribution_and_policy(template):
    types = {r["Type"] for r in template["Resources"].values()}
    assert {"AWS::S3::Bucket", "AWS::CloudFront::OriginAccessControl", "AWS::CloudFront::Distribution",
            "AWS::S3::BucketPolicy"} <= types


def test_bucket_is_private_and_versioned(template):
    props = template["Resources"]["SiteBucket"]["Properties"]
    block = props["PublicAccessBlockConfiguration"]
    assert all(block.values()) and len(block) == 4
    assert props["VersioningConfiguration"]["Status"] == "Enabled"  # 誤って壊したとき、前の版へ戻せる
    assert template["Resources"]["SiteBucket"]["DeletionPolicy"] == "Retain"


def test_only_this_cloudfront_distribution_can_read_the_bucket(template):
    stmts = template["Resources"]["SiteBucketPolicy"]["Properties"]["PolicyDocument"]["Statement"]
    assert len(stmts) == 1
    s = stmts[0]
    assert s["Principal"] == {"Service": "cloudfront.amazonaws.com"}  # 全員（*）には開けない
    assert s["Action"] == "s3:GetObject"
    assert "AWS:SourceArn" in s["Condition"]["StringEquals"]  # このディストリビューションだけ


def test_viewers_are_redirected_to_https_and_get_index_html(template):
    cfg = template["Resources"]["SiteDistribution"]["Properties"]["DistributionConfig"]
    assert cfg["DefaultCacheBehavior"]["ViewerProtocolPolicy"] == "redirect-to-https"
    assert cfg["DefaultRootObject"] == "index.html"
    assert cfg["DefaultCacheBehavior"]["AllowedMethods"] == ["GET", "HEAD"]  # 書き込みは許さない


def test_template_has_no_account_id_or_keys():
    text = TEMPLATE.read_text(encoding="utf-8")
    import re

    assert not re.search(r"\b\d{12}\b", text)  # アカウントIDは書かない
    assert "AKIA" not in text


def test_deploy_workflow_masks_the_account_id_and_invalidates_the_cache():
    text = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert "::add-mask::" in text
    assert text.index("::add-mask::") < text.index("s3 sync")  # 送る前にマスクする
    assert "create-invalidation" in text


def test_deploy_workflow_checks_the_public_url_after_deploying():
    text = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert text.index("create-invalidation") < text.index("公開URLの動作確認")
    assert "results/benchmark_v5.json" in text and "print/v5/fuji-a4.pdf" in text


def test_deploy_workflow_runs_the_browser_check_on_the_public_url():
    text = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert "scripts/e2e-hosting.js" in text
    assert text.index("公開URLの動作確認") < text.index("ブラウザで3画面の動作確認")
    assert (ROOT / "scripts" / "e2e-hosting.js").exists()


def test_hosting_workflow_builds_the_frontend_and_ships_its_output():
    """画面は frontend/ をビルドして送る（#51）。app/ の中身（結果・PDF・移していない画面）は、公開ディレクトリとして dist に含まれる。"""
    workflow = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert "npm run build" in workflow and 'aws s3 sync frontend/dist "s3://$BUCKET"' in workflow
    assert '"frontend/**"' in workflow  # frontend の変更でも、配信する
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert '{"dir":"frontend"}' in ci  # frontend のテストも、CIで実行する


def test_the_root_page_belongs_to_the_react_app():
    """ルートの画面（プレビュー）は React。app/ に同名のindex.htmlがあると、ビルド結果と衝突する。"""
    assert (ROOT / "frontend" / "index.html").exists()
    assert not (ROOT / "app" / "index.html").exists()
    vite = (ROOT / "frontend" / "vite.config.ts").read_text(encoding="utf-8")
    assert "publicDir: '../app'" in vite
    # CIのテストと配信workflowは submodule（dev-standards）を取得しない。設定は、そこを読まずに、自己完結させる（#72）
    for name in ("vite.config.ts", "tsconfig.app.json", "tsconfig.node.json"):
        text = (ROOT / "frontend" / name).read_text(encoding="utf-8")
        refs = [l for l in text.splitlines() if ("import " in l or '"extends"' in l) and "../dev-standards" in l]
        assert not refs, (name, refs)
