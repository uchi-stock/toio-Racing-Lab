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
- 実装を頼むと、作業用ブランチを作り、PRまで作る。承認とマージは、人が行う
- 先頭が`@claude`でないコメントでは、起動しない（説明文の途中に書いても、動かない）

## ラベルで、自動で着手させる（#351）

イシューにラベル`ready-for-auto`を付けると、Claudeが自動で着手し、PRまで作る。
着手は、ラベルを付けた瞬間に始まる。

- 付ける前に、完了条件を、チェックリストで書く。途中のイシューには、付けない
- 上限は、1日10件・同時に1件である。超えた分は、毎時、重要度の高い順に、自動で拾い直される
  - 拾い直す時間帯は、24時間にする（#657。開発共通と同じ）。夜中に待機が解けても、すぐ拾い直される
  - 変わるのは、`.github/pending-workflow-patches/657.patch` を適用したあとから。適用前は、日本時間の9時台〜21時台である
- 順番がある作業は、本文に`依存: #N`と書く。#Nが開いている間は、拾われない
- 着手すると、ラベルが`auto-running`に変わる。PRが作られなければ、`needs-human`が付く。コメントの質問に答え、ラベルを付け直す
- Claudeは、PRの前に、`pytest`と、画面のlint・テスト・ビルドを動かす。学習（PPO）は、動かさない
- 止めたいときは、ラベルを外す

### コメントで再開する（#655）

この動きは、`.github/pending-workflow-patches/655.patch`を適用したあとから始まる。

- `needs-human`が付いたイシューに、「回答」か「再開」で始まるコメントを付ける。例は、`回答 2`である
- 使えるのは、リポジトリの管理者か、イシューの起票者だけである
- 「回答を受け取りました。再開します。」とコメントが付き、ラベルが`ready-for-auto`に変わる
- すぐには着手しない。毎時の拾い直し（日本時間の9時台〜21時台）を待つ

仕組みと手順は、[dev-standardsの説明](https://github.com/bamiyanapp/dev-standards/blob/main/docs/claude-auto-pickup-setup.md)を参照する。

## 守ること

- 起動できるのは、書き込み権限のある人だけである
- Claudeは、PRの承認とマージをしない。承認とマージは、人が行う
- workflowを変えるPRは、自動マージの対象外である。人の承認が要る
- 費用は、サブスクリプションの利用量から出る。1回の上限は、30ターン・30分である
- 報告や説明のコメントの先頭に、`@claude`を置かない（起動して、利用量を使う）
