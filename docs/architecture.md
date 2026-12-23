# 構成（アーキテクチャ）

toio AI Racing Lab の構成を説明する。概要・設計の全体像は[`README.md`](../README.md)を参照する。

技術構成の判断（標準構成との差と、理由）は[`docs/tech-stack.md`](tech-stack.md)を参照する。

## クラウド学習・スマホアプリ設計

詳細は #2 を参照する。

### 構成

| 役割 | サービス |
| --- | --- |
| アプリ配信 | Amazon S3 + CloudFront |
| 認証 | Amazon Cognito |
| API・学習ジョブ受付 | API Gateway + Lambda |
| ジョブ・設定・進捗・モデル情報 | DynamoDB |
| ジョブのキュー・実行管理 | AWS Batch |
| 学習実行 | Fargate Spot（不可なら通常Fargate） |
| モデル・チェックポイント・結果・ログ | Amazon S3 |
| 監視 | CloudWatch |
| CI/CD | GitHub Actions（OIDC認証） |

### 処理フロー

1. スマホから報酬関数・学習パラメータ・コースを指定する
2. API Gateway経由でLambdaへ学習リクエストを送る
3. Lambdaが入力値と予算を検証する
4. DynamoDBへ学習ジョブを登録する
5. AWS Batchへジョブを投入する
6. Fargate上で、シミュレーターを動かし、PPOで学習する
7. チェックポイントと最終モデルをS3へ保存する
8. 評価結果とジョブ状態をDynamoDBへ反映する
9. スマホから進捗・結果を確認する

学習は非同期で実行する。アプリを閉じても処理は継続する。

### コスト要件

- 学習1回あたりの学習コンピュート費用を $0.10 未満とする
- 初期リソースは 1 vCPU / 2 GB / GPUなし
- 開始前に概算費用を算出し、予算超過の恐れがあれば開始させない
- 実行時間の上限を設け、超過時は停止する
- チェックポイントをS3へ保存し、Spot中断時は再実行する
- 学習回数・実行時間・実費を記録する
- API・DB・ストレージ・ログ・通信の共通費用は別途管理する

### ジョブ状態

`QUEUED` / `RUNNING` / `CHECKPOINTING` / `EVALUATING` / `COMPLETED` / `FAILED` / `CANCELLED` / `BUDGET_EXCEEDED`

### 費用の最適化

- 描画を止めたヘッドレス学習、NumPyによる物理演算
- 並列実行数の制御
- Quick / Standard / Deep の学習モード
- 継続学習（毎回ゼロから学習しない）
- ジョブ単位のCPU・メモリ・実行時間の制限
- 低利用時はコンピュートを保持しない

### GitHub Actionsの役割

本番ユーザーの学習には使わない。開発・運用に使う。

- Python・シミュレーター・Gymnasium環境のテスト
- PPOの短時間スモークテスト
- Dockerビルド、ECR登録、AWSデプロイ
- AWS認証はOIDCとし、長期アクセスキーをSecretsに保存しない

## 機能領域

3つの領域で構成する。初期はRacing SimulatorとAI Garageを優先する。
学習の実行はAWSクラウド、操作はスマホで行う。

| 領域 | 内容 |
| --- | --- |
| Racing Simulator | 2D物理シミュレーション、コース生成、車両モデル、コースアウト判定、可視化、走行ログ |
| AI Garage | 報酬関数・学習パラメータのカスタマイズ、学習実行、結果の可視化、モデル保存・バージョン管理・比較 |
| Racing Community | モデル・コース共有、タイムアタック、ランキング、AI同士の比較、競技会 |

## システムアーキテクチャ

```text
                    toio AI Racing Lab
                            |
             +--------------+--------------+
             |                             |
       Racing Simulator                AI Garage
             |                             |
       Course Generator              Customization
             |                             |
       Physics Engine                Reward Function
             |                             |
       Vehicle Model                 Training Config
             |                             |
             +--------------+--------------+
                            |
                     Gymnasium Env
                            |
                       PPO Trainer
                            |
                      Trained Model
                            |
                    Model Registry
                            |
             +--------------+--------------+
             |                             |
        Simulator Test                 Real toio
             |                             |
        Evaluation                  BLE Interface
             |                             |
             +--------------+--------------+
                            |
                     Racing Results
                            |
                    Racing Community
```
