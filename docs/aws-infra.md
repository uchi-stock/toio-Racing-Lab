# AWS学習基盤（#4）

学習をAWSのクラウドで行うための基盤。Phase 2（#4）で、少しずつ作る。

## 構成の方針

- 学習の実行は、**Step Functions + ECS Fargate（Spot優先）**。当初の設計はAWS Batchだったが、使っているIAMユーザーにBatchの権限がないため、権限が要らないこの構成にした
- 目標は、学習1回あたりの計算費用 $0.10 未満（[benchmark-phase1.md](benchmark-phase1.md)）
- GPUは使わない。1 vCPU・メモリ2GBを基本とする
- 東京リージョン（`ap-northeast-1`）

## 第1弾: 土台（`infra/foundation.yml`）

CloudFormationのスタック `toio-lab-foundation`。使っていない間は、費用がほぼ発生しない。

| 名前 | 内容 |
| --- | --- |
| S3バケット | モデル・チェックポイント・評価結果。公開は全て遮断・暗号化。チェックポイントは14日で自動削除 |
| DynamoDB表 | 学習ジョブの状態（オンデマンド課金）。`training_id` が主キー、ユーザー別の索引 |
| DynamoDB表（利用者） | 名前・メールの記録（[ログイン](login.md)）。`user_id` が主キー。暗号化・復元あり・期限なし（#686） |
| ECRリポジトリ | 学習イメージ。直近5つを残して自動削除 |
| ECSクラスター | FargateとFargate Spotを使う設定。既定はSpot |
| ECSタスク定義 | 1 vCPU・2GB。起動は、まだしない |
| IAMロール | 実行用と、権限用。該当のバケットと表だけに限定 |
| CloudWatchのログ | 学習のコンテナのログ。14日で自動削除（APIのログは、無期限。[ログイン](login.md)） |

- バケットと表は、スタックを削除しても残る（`Retain`）
- アカウントIDなどは、テンプレートに書かない（疑似パラメータで参照する）

## 運用監視（`infra/monitoring.yml`、#231）

失敗を、画面を見る前に、メールで知るための仕組み。通知の経路は、Alarm・EventBridgeからSNSを経て、メールへ届く。

| 拾う失敗 | 仕組み |
| --- | --- |
| 学習の依頼API（Lambda）のエラー | CloudWatch Alarm（`Errors` が1以上） |
| 学習のECSタスクの異常終了 | EventBridge（終了コードが0でない停止） |

- 通知先のメールアドレスは、公開リポジトリに書かない。GitHubのSecret（`ALARM_EMAIL`）から、デプロイのときに、CloudFormationのパラメータ（`NoEcho`）で渡す
- Secretが未登録なら、通知の部分だけをスキップする。ほかのスタックのデプロイは、止まらない
- 配備のjobは、`.github/pending-workflow-patches/231.patch` を適用してから動く。適用前は、テンプレートだけがあり、通知は届かない
- SNSのメール購読は、届く確認メールのリンクを押して、初めて有効になる。押すまでは、通知は届かない
- 終了コードが無い失敗は、拾わない。イメージ取得の失敗など、タスクを起動できなかった場合が該当する
- 費用は、Alarm1本で月 約 $0.10。SNSのメールは、ほぼ無料である

監査の「運用監視」が達成と判定される条件は、次の全てを満たすことである。テンプレートがあるだけでは、達成にならない。

1. Secret（`ALARM_EMAIL`）が登録され、購読の確認が済んでいる
2. デプロイの実行ログで、監視のステップが skipped でない
3. わざと失敗させて、通知メールが実際に届くことを確かめている

## デプロイ

- `infra/` を変更して `main` にマージすると、GitHub Actions（`aws-deploy.yml`）が、スタックを作成・更新する
- キーは、GitHubのSecrets（`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`）から読む。リポジトリには書かない
- Actionsのログは公開される。アカウントIDはマスクし、結果はスタックの状態と、失敗したリソースだけを表示する
- 設計では、長期のアクセスキーを避け、OIDCを使う方針だった。今は、登録済みのキーを使う。OIDCへの移行は、後で行う

## 次の弾

1. 学習イメージのビルドとECRへの登録（`.github/workflows/train-image.yml`。#142で作成）
2. 学習の受付API（#141で作成。[docs/training-api.md](training-api.md)）と、学習のコンテナ（#142で作成）。Step Functionsは使わず、APIがECSを直接起動する（Spotの中断は、利用者へ知らせて終わり）
3. **初回の実際の学習**（#25。利用者の承認が要る）。承認後に、`TrainingStart` をオンにする
4. Fargate Spotの実費の計測（[学習の実行コスト](../CLAUDE.md)の方針の範囲内）
