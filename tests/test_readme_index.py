"""READMEの整理（#306）を守る。READMEは入口だけにして、設計・仕様は docs/ へ置く。"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
README = (ROOT / "README.md").read_text(encoding="utf-8")


def test_readme_stays_short():
    assert len(README.split("\n")) <= 100  # スマホで読み切れる長さ。長くなったら、docs/へ移す


def test_every_doc_is_listed_in_the_readme_table():
    rows = [l for l in README.split("\n") if l.startswith("|") and "docs/" in l]
    listed = set(re.findall(r"\(docs/([\w-]+)\.md\)", "\n".join(rows)))
    existing = {p.stem for p in (ROOT / "docs").glob("*.md")}
    assert existing - listed == set(), f"表に載っていないドキュメント: {sorted(existing - listed)}"
    assert listed - existing == set(), f"存在しないドキュメントへのリンク: {sorted(listed - existing)}"


def test_links_between_readme_and_docs_are_not_broken():
    for path in [ROOT / "README.md", *sorted((ROOT / "docs").glob("*.md"))]:
        for target in re.findall(r"\]\(([^)\s#]+)(?:#[^)]*)?\)", path.read_text(encoding="utf-8")):
            if re.match(r"^(https?:|mailto:)", target):
                continue
            if "dev-standards/" in target:
                continue  # サブモジュール。CIの単体テストの環境には、取得されていない
            assert (path.parent / target).resolve().exists(), f"{path.name}: リンク切れ {target}"
