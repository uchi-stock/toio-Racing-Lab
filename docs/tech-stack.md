# 技術構成の判断（標準構成との比較）

アプリの方向性が固まったため、標準構成に沿って、技術構成を見直した（#49・#190）。
標準は、[`dev-standards/docs/intro/standard-tech-stack/standard-tech-stack-01.md`](../dev-standards/docs/intro/standard-tech-stack/standard-tech-stack-01.md)の「選定の考え方」である。
本書は、要素ごとの判断と、標準との差を残す。差には、理由と、見直す条件を添える。

## 要素ごとの判断

| 要素 | 現状 | 標準との差 |
|---|---|---|
| 1. フロントエンド | React 19 + Vite + TypeScript + Bootstrap。全画面を移行済み（[`frontend.md`](frontend.md)） | なし |
| 2. ログイン | Googleの本人確認（IDトークン）を、サーバーで直接検証する（[`login.md`](login.md)） | なし。標準の2案のうちの1つ |
| 3. バックエンドAPI | Lambda Function URL + DynamoDB。CloudFormationで作る（`infra/api.yml`） | **あり**（次の節） |
| 4. ホスティング | S3 + CloudFront（[`hosting.md`](hosting.md)） | なし |
| 5. PWA | 標準の更新・ローディングのパターン | なし |
| 6. CI/CD | 共通のCI・CD（`reusable-ci`・`reusable-cd`）。semantic-release。PRでのE2E（#192）と、Renovateによる更新の自動取り込み（#191）も導入済み | なし |
| 7. コミット規約 | Conventional Commits・commitlint | なし |

## APIが標準と違う点

標準は、OSLS + Lambda + API Gateway + DynamoDB（REST）である。
このリポジトリは、API Gatewayを使わず、Lambda Function URLで公開している。
今は、この差を、そのままにする。

- 理由1: 利用者に見える差が無い
- 理由2: 追加の費用が無い。API Gatewayは、リクエストごとに課金される
- 理由3: 費用が出る操作は、学習だけである。ログイン、利用者ごとの1日の上限、全体の上限、1回の予算で、すでに歯止めがある（[`training-api.md`](training-api.md)）
- 理由4: OSLSへ移すと、デプロイの方式と、画面側のAPIのアドレスが変わる。得るものに比べて、移行の危険が大きい
- 守り方: CORSの許可オリジンの制限と、短命のBearerトークンで守る。標準が「別オリジン構成で、支障なく運用できている」とする形と同じである

### 見直す条件

次のどれかが起きたら、API Gatewayへ移す。

- 公開のAPIに、悪用（大量のリクエスト）の兆しが出た
- スロットリング、WAF、独自ドメインが要る
- WebSocket（リアルタイムの双方向通信）が要る

## セキュリティスキャン（CodeQL）

`.github/workflows/codeql.yml`が、共通の`reusable-codeql.yml`を呼び出す（#208）。
言語は、`javascript-typescript`（画面）と`python`（API・シミュレーター）である。
PR・`main`へのpush・週1回の定期実行で動く。必須チェックにはしていない。

## 標準の対象外

次は、Webの標準構成の対象外である。標準の「この索引に無いもの」に当たる。

- シミュレーターと強化学習（`toio_racer/`、Python）
- 学習の実行基盤（ECS Fargate。[`aws-infra.md`](aws-infra.md)）

## dev-standardsの更新の取り込み

dev-standardsは、submodule、共通ワークフローのタグ、`self_ref`の3か所で参照している。
更新は、Renovateと`dev-standards-adoption` Skillで取り込む決まりである。
`renovate.json`が、共通設定（`github>bamiyanapp/dev-standards`）を継承する。
Renovateのアプリを有効にすると、submodule・タグ・`self_ref`を1つのPRへ束ねて提案する。
依存更新のPRには、`enable_dependency_risk_summary`により、更新のリスクがコメントで付く（#191）。
