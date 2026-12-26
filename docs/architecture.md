# 構成（アーキテクチャ）

toio AI Racing Lab の構成を説明する。概要・設計の全体像は[`README.md`](../README.md)を参照する。

技術構成の判断（標準構成との差と、理由）は[`docs/tech-stack.md`](tech-stack.md)を参照する。

## クラウド学習・スマホアプリ設計

当初の設計は #2 を参照する。次は、現在の実装の構成である。
設計から変えた点（認証・API・学習の実行基盤）の判断は、[`docs/tech-stack.md`](tech-stack.md)と[`docs/aws-infra.md`](aws-infra.md)に残す。

### 構成

| 役割 | サービス |
| --- | --- |
| アプリ配信 | Amazon S3 + CloudFront |
| 認証 | Googleアカウントのログイン（IDトークンをサーバーで直接検証。[`docs/login.md`](login.md)） |
| API・学習ジョブ受付 | Lambda Function URL + Lambda |
| ジョブ・設定・進捗・モデル情報 | DynamoDB |
| 学習実行 | ECS Fargate Spot（APIがタスクを直接起動する） |
| モデル・結果・ログ | Amazon S3（モデルと走行データ）・CloudWatch Logs |
| 監視 | CloudWatch Logs。失敗のメール通知は、配備と購読の確認後に有効になる（#231、[`docs/aws-infra.md`](aws-infra.md)） |
| CI/CD | GitHub Actions（AWS認証は、登録済みのアクセスキーをSecretsから読む。OIDCへの移行は後で行う） |

### 処理フロー

1. スマホから報酬関数・学習パラメータ・コースを指定する
2. Lambda Function URL経由でLambdaへ学習リクエストを送る
3. Lambdaが入力値と予算を検証する
4. DynamoDBへ学習ジョブを登録する
5. APIがECS Fargateのタスクを直接起動する
6. Fargate上で、シミュレーターを動かし、PPOで学習する
7. 最終モデルと走行データをS3へ保存する
8. 評価結果とジョブ状態をDynamoDBへ反映する
9. スマホから進捗・結果を確認する

学習は非同期で実行する。アプリを閉じても処理は継続する。

### コスト要件

- 学習1回あたりの学習コンピュート費用を $0.10 未満とする
- 初期リソースは 1 vCPU / 2 GB / GPUなし
- 開始前に概算費用を算出し、予算超過の恐れがあれば開始させない
- 実行時間の上限を設け、超過時は停止する
- 学習の途中経過（チェックポイント）は、タスクの中に保存する。Spot中断時は自動で再実行せず、利用者へ知らせて終わる
- 学習回数・実行時間・費用の見積もり（`actual_cost_estimate`）を記録する。AWSの請求の実額との突き合わせは、まだ行っていない
- API・DB・ストレージ・ログ・通信の共通費用は別途管理する

### ジョブ状態

`QUEUED` / `RUNNING` / `CHECKPOINTING` / `EVALUATING` / `COMPLETED` / `FAILED` / `CANCELLED` / `BUDGET_EXCEEDED`

### 費用の最適化

- 描画を止めたヘッドレス学習、NumPyによる物理演算
- 1日の学習回数の上限（利用者ごと・全体。[`docs/training-api.md`](training-api.md)）
- Quick / Standard / Deep の学習モード
- 継続学習（毎回ゼロから学習しない）
- ジョブ単位のCPU・メモリ・実行時間の制限
- 低利用時はコンピュートを保持しない

### GitHub Actionsの役割

本番ユーザーの学習には使わない。開発・運用に使う。

- Python・シミュレーター・Gymnasium環境のテスト
- PPOの短時間スモークテスト
- Dockerビルド、ECR登録、AWSデプロイ
- AWS認証は、登録済みのアクセスキーをGitHubのSecretsから読む。OIDCへの移行は、後で行う（[`docs/aws-infra.md`](aws-infra.md)）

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
