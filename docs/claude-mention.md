# `@claude`で作業を頼む

Issue・PRのコメントの先頭に`@claude`と書くと、Claudeが応答する。
実装を頼めば、作業用ブランチを作り、コミットを積む。
スマホのブラウザだけで使える（[#344](https://github.com/uchi-stock/toio-Racing-Lab/issues/344)）。

中身は、dev-standardsの共通workflowである。
仕組み・入力・費用・つまずきの対処は、[dev-standardsの説明](https://github.com/bamiyanapp/dev-standards/blob/main/docs/claude-code-github-actions.md)を参照する。

## 最初に1回だけ（利用者の作業）

1. [Claude GitHub App](https://github.com/apps/claude/installations/select_target)を、このリポジトリに入れる
2. Settings → Secrets and variables → Actions → **Repository secrets**に、`CLAUDE_CODE_OAUTH_TOKEN`を登録する

登録する値は、`sk-ant-oat01-`で始まる長い文字列である。
`#`を含む値は、認証コードである。登録するものではない。

登録するまでは、`@claude`と書いても、手順が出るだけで、応答は付かない。

## 使い方

- Issueのコメントの先頭に、`@claude`と、頼みたいことを書く
- 例: `@claude このIssueを、3行で要約して`
- 実装を頼むと、作業用ブランチが作られる。返信の「Create PR」から、PRを作る
- 先頭が`@claude`でないコメントでは、起動しない（説明文の途中に書いても、動かない）

## 守ること

- 起動できるのは、書き込み権限のある人だけである
- Claudeは、PRの承認とマージをしない。承認とマージは、人が行う
- workflowを変えるPRは、自動マージの対象外である。人の承認が要る
- 費用は、サブスクリプションの利用量から出る。1回の上限は、30ターン・30分である
- 報告や説明のコメントの先頭に、`@claude`を置かない（起動して、利用量を使う）
