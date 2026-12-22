"""旧URL（GitHub Pages）の案内ページのテスト（#50）。"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NOTICE = ROOT / "legacy-notice"
NEW_URL = "https://d30ikm157go1ne.cloudfront.net"


def test_index_and_404_link_to_the_new_url():
    for name in ("index.html", "404.html"):
        text = (NOTICE / name).read_text(encoding="utf-8")
        assert NEW_URL + "/" in text  # 新しいURLへのリンク
        assert 'name="robots" content="noindex"' in text


def test_notice_does_not_redirect_automatically():
    text = (NOTICE / "index.html").read_text(encoding="utf-8")
    assert "http-equiv" not in text  # 自動では移動しない（リンクだけを貼る）
    assert "location.replace" not in text and "location.href =" not in text


def test_old_service_worker_clears_caches_and_unregisters():
    text = (NOTICE / "sw.js").read_text(encoding="utf-8")
    assert "caches.delete" in text and "unregister()" in text
    assert 'addEventListener("fetch"' not in text  # もう画面を保存しない


def test_pages_workflow_deploys_only_the_notice():
    text = (ROOT / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
    assert "path: legacy-notice" in text
    assert "path: app" not in text
