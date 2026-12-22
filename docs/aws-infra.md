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
| ECRリポジトリ | 学習イメージ。直近5つを残して自動削除 |
| ECSクラスター | FargateとFargate Spotを使う設定。既定はSpot |
| ECSタスク定義 | 1 vCPU・2GB。起動は、まだしない |
| IAMロール | 実行用と、権限用。該当のバケットと表だけに限定 |
| CloudWatchのログ | 14日で自動削除 |

- バケットと表は、スタックを削除しても残る（`Retain`）
- アカウントIDなどは、テンプレートに書かない（疑似パラメータで参照する）

## デプロイ

- `infra/` を変更して `main` にマージすると、GitHub Actions（`aws-deploy.yml`）が、スタックを作成・更新する
- キーは、GitHubのSecrets（`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`）から読む。リポジトリには書かない
- Actionsのログは公開される。アカウントIDはマスクし、結果はスタックの状態と、失敗したリソースだけを表示する
- 設計では、長期のアクセスキーを避け、OIDCを使う方針だった。今は、登録済みのキーを使う。OIDCへの移行は、後で行う

## 次の弾

1. 学習イメージのビルドとECRへの登録（GitHub Actions）
2. Step Functionsで、学習ジョブを起動する（予算の確認・状態の更新・Spotの中断時の再実行）
3. Lambda + API Gateway（学習の受付・進捗の取得）。**ログインの土台は、作成済み**（`infra/api.yml`。[docs/login.md](login.md)）。学習の受付は、#141
4. Fargate Spotの実費の計測（[学習の実行コスト](../CLAUDE.md)の方針の範囲内）
