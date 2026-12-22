// semantic-release の設定。コミットメッセージの規約（Conventional Commits）から、バージョンを自動で決める（#53）。
//   feat → minor（0.1.0 → 0.2.0）／ fix・refactor → patch ／ docs・chore → リリースしない
//   破壊的変更（feat!: など）→ major
// release-config.cjs は、dev-standards の共通設定。CD（reusable-cd.yml）が、実行のたびにコピーする
// （enable_shared_release_config）。コピーは、リポジトリには置かない（.gitignore）。
const { buildReleaseConfig } = require("./release-config.cjs");

module.exports = buildReleaseConfig({
  repositoryUrl: "https://github.com/uchi-stock/toio-Racing-Lab.git",
  // リリースのコミットに含めるもの。画面に出すバージョンは、package.json から読む
  gitAssets: ["CHANGELOG.md", "package.json", "package-lock.json"],
  // 既定の「CHANGELOG→JSON変換」は、画面にchangelogを出す場合のもの。今は使わない
  changelogPrepareCmd: "true",
});
