"""画面の配信（S3 + CloudFront）のテンプレートの静的な確認（#50）。AWSには接続しない。"""

import json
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


def test_distribution_is_retained_so_the_public_url_does_not_disappear(template):
    """公開URL（CloudFrontのドメイン）は、ディストリビューションを消すと、取り直せない（#678）。"""
    distributions = {k: r for k, r in template["Resources"].items() if r["Type"] == "AWS::CloudFront::Distribution"}
    assert list(distributions) == ["SiteDistribution"]  # 論理IDを変えると、別のディストリビューションができ、URLが変わる
    assert distributions["SiteDistribution"].get("DeletionPolicy") == "Retain"  # スタックを消しても残す
    assert distributions["SiteDistribution"].get("UpdateReplacePolicy") == "Retain"  # 置き換えでも残す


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
    assert "results/benchmark_v5.json" in text and "print/v5/fuji-a4.pdf" in text  # 旧版（v5）も残っている
    assert "results/benchmark_v6.json" in text and "print/v6/fuji-a3.pdf" in text  # v6（A3。#256）。印刷は、v7でも、これを使う
    assert "results/benchmark_v7.json" in text and "results/index_v7.json" in text  # 現在の版（v7。旋回の限界。#184）


def test_deploy_workflow_runs_the_browser_check_on_the_public_url():
    text = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert "scripts/e2e-hosting.js" in text
    assert text.index("公開URLの動作確認") < text.index("ブラウザで3画面の動作確認")
    assert (ROOT / "scripts" / "e2e-hosting.js").exists()


def test_hosting_workflow_builds_the_frontend_and_ships_its_output():
    """画面は frontend/ をビルドして送る（#51）。app/ の中身（結果・PDF・移していない画面）は、公開ディレクトリとして dist に含まれる。"""
    workflow = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert "npm run build" in workflow and 'aws s3 sync frontend/dist "s3://$BUCKET"' in workflow
    assert "workflow_call" in workflow  # 配信は、CD（cd.yml）が、リリースのあとに呼び出す（#53）
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert '"dir":"frontend"' in ci  # frontend のテストも、CIで実行する
    assert '"coverage_threshold":80' in ci  # frontend のカバレッジ閾値（#195）。実測より少し下で、段階的に上げる
    assert 'coverage_unmeasured_mode: "fail"' in ci
    assert "enable_e2e_test: true" in ci  # PRで、画面のE2Eを動かす（#192）
    assert "enable_dependency_risk_summary: true" in ci  # 依存更新のPRに、リスクをコメントで出す（#191）
    import json

    renovate = json.loads((ROOT / "renovate.json").read_text(encoding="utf-8"))
    assert "github>bamiyanapp/dev-standards" in renovate["extends"]  # 共通設定を継承する（#191）  # テストの無いソースが集計から消えたら、CIを失敗させる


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


def test_cd_releases_by_conventional_commits_then_deploys_the_released_commit():
    """mainへのマージで、コミットメッセージの規約からバージョンを決め（semantic-release）、そのコミットを配信する（#53）。"""
    cd = (ROOT / ".github" / "workflows" / "cd.yml").read_text(encoding="utf-8")
    assert "reusable-cd.yml@" in cd and "enable_shared_release_config: true" in cd
    assert "needs: release" in cd  # リリースが失敗したら、配信しない（前のバージョンのまま残る）
    assert "release_commit_sha" in cd  # バージョンを更新したコミットを、配信する
    assert "branches: [main]" in cd
    deploy = (ROOT / ".github" / "workflows" / "hosting-deploy.yml").read_text(encoding="utf-8")
    assert "branches: [main]" not in deploy  # 配信の起動は、CDに一本化する（二重に配信しない）


def test_release_config_follows_conventional_commits():
    """.releaserc.cjs は、共通のリリース設定（feat→minor・fix→patch）を使う。依存は、ルートのpackage.jsonに置く。"""
    rc = (ROOT / ".releaserc.cjs").read_text(encoding="utf-8")
    assert 'require("./release-config.cjs")' in rc and "buildReleaseConfig" in rc
    assert "release-config.cjs" in (ROOT / ".gitignore").read_text(encoding="utf-8")  # CDがコピーする。置かない
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    assert pkg["version"]  # 画面に出すバージョンの元
    for name in ("semantic-release", "@semantic-release/commit-analyzer", "@semantic-release/changelog",
                 "@semantic-release/git", "@semantic-release/github", "@semantic-release/npm",
                 "@semantic-release/exec", "@semantic-release/release-notes-generator"):
        assert name in pkg["devDependencies"], name


def test_backend_coverage_threshold_is_enforced_in_the_root_test_script():
    """Pythonのカバレッジ閾値（#201）。共通CIの閾値はJS向けのため、pytest-cov 自身の閾値で、同じ効果を得る。"""
    import json

    script = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]["test"]
    assert "--cov=toio_racer" in script  # toio_racer 配下の全ファイルを数える（import されないファイルも0%として）
    assert "--cov-fail-under=85" in script  # 実測（90%）より少し下。段階的に上げる
    pyproject = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert "pytest-cov" in pyproject  # 開発用の依存に入っている


def test_codeql_workflow_scans_both_languages():
    """セキュリティスキャン（#208）。共通のCodeQLを、画面（TypeScript）とPythonの両方に、PRと定期実行で動かす。"""
    codeql = (ROOT / ".github" / "workflows" / "codeql.yml").read_text(encoding="utf-8")
    assert "reusable-codeql.yml@" in codeql
    assert '"javascript-typescript"' in codeql and '"python"' in codeql
    assert "pull_request:" in codeql and "schedule:" in codeql


def test_frontend_lint_is_configured_and_warnings_do_not_grow():
    """lint（#210）。警告は、増えないように、--max-warnings で守る。a11y・sonarjs・複雑度のルールを持つ。"""
    import json

    pkg = json.loads((ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))
    assert "--max-warnings" in pkg["scripts"]["lint"]
    config = (ROOT / "frontend" / "eslint.config.js").read_text(encoding="utf-8")
    for needle in ("jsx-a11y", "sonarjs", "complexity", "max-lines", "no-unused-vars"):
        assert needle in config
    assert pkg["devDependencies"]["typescript"].lstrip("~^").startswith("6.")  # typescript-eslint が TS 7 に未対応


def test_text_lint_is_enabled_and_architecture_doc_is_indexed():
    """ドキュメント運用（#214）。textlintをCIで動かし、構成の文書をREADMEの目次に載せる。"""
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "enable_text_lint: true" in ci
    assert "docs/*.md" in ci and "README.md" in ci
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for doc in ("architecture", "customization", "simulator-print", "simulator-fixed-courses"):
        assert (ROOT / "docs" / f"{doc}.md").exists()
        assert f"docs/{doc}.md" in readme


def test_duplication_check_is_enabled_with_the_standard_threshold():
    """コード重複検知（モダナイズ）。標準の目標値（5%）で、重複が増えないように守る。"""
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "enable_duplication_check: true" in ci
    assert "duplication_threshold: 5" in ci


def test_lint_has_no_warnings_and_every_rule_is_an_error():
    """lint（#213）。警告は0件で、全てのルールが error。警告化の仕組みは、持たない。"""
    config = (ROOT / "frontend" / "eslint.config.js").read_text(encoding="utf-8")
    assert "const LEVEL = 'error'" in config
    assert "toWarn" not in config
    package = json.loads((ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))
    assert package["scripts"]["lint"] == "eslint . --max-warnings 0"
