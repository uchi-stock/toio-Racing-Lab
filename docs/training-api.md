# 学習の依頼API（#141・#144）

アプリから、学習を依頼し、結果を見るためのAPI。入口は、ログインと同じLambdaの関数URL（`infra/api.yml`）。**全てログインが要る**（`Authorization: Bearer <セッション>`）。

## 画面の流れ（全体）
1. 画面（#143）が、設定を決めて `POST /trainings` を呼ぶ
2. APIが、入力・予算・1日の回数を確認し、ジョブをDynamoDBへ保存して、学習のコンテナ（ECS Fargate Spot）を起動する
3. コンテナ（#142）が、学習し、固定コースを計測し、結果をS3とDynamoDBへ保存する
4. 画面が、一覧・状態を引き、完了したらタイムを出す。「シミュレーター」で、走行データを、トップページと同じ描画で再生する

## エンドポイント
| 操作 | 内容 |
|---|---|
| `GET /trainings/options` | 画面の初期値（学習モード・報酬の初期値・予算・今日の残り回数） |
| `POST /trainings/estimate` | 設定からの概算の費用・時間。予算内か |
| `POST /trainings` | 学習の依頼。受け付けると `202`（状態 `QUEUED`） |
| `GET /trainings` | 自分の学習の一覧（新しい順・50件）と、今日の回数 |
| `GET /trainings/{id}` | 状態・進み具合・結果（タイム・検証） |
| `GET /trainings/{id}/laps` | 走行データ（シミュレーターの再生用）。完了したものだけ |

- 依頼の本文: `training_config`（`timesteps` または `mode`、`action_mode`、`reaction`、ハイパーパラメータ）・`reward_config`・`track_set`（コースの条件）・`parent_model_id`（続きから学習する、自分の完了したジョブ）
- 他人のジョブは、無いのと同じ扱い（`404`）。保存先のパスと利用者のIDは、返さない

## 断る条件（サーバー側で確認。画面や私の操作では、すり抜けられない）
- **予算**: 学習1回の概算費用が $0.10 を超えるときは、始めない（`422`。理由つき）
- **1日の回数**: 利用者ごとに50回、**全体で100回**（環境変数で変える）。誰でもGoogleでログインできるため、全体の上限を置いた。1日の区切りは日本時間。予算で断った依頼と、起動できなかった依頼は、数えない（`429`）
- 入力が範囲外（学習回数・未知の設定など）は `400`。起動できなかったときは `503`（利用者には、同じ案内。詳細はログ）
- 数え方は、ジョブの全件を読む。件数が増えたら、日ごとの集計に変える

## 学習の起動（オン・オフ）
`TRAINING_START`（`infra/api.yml` の `TrainingStart`）が `off` の間は、依頼を受け付けず、保存もしない（`503`・準備中）。学習のコンテナのイメージ（#142）ができたら、`on` にする。

## 構成のメモ
- 保存先は、土台（`infra/foundation.yml`）のジョブのテーブル。ジョブ全体をJSONで1項目に入れ、利用者ごとの一覧は索引 `by-user` で引く（`toio_racer/jobs/dynamo_store.py`）
- LambdaのロールがDynamoDBで使えるのは、取得・保存・検索だけ。起動できるのは、学習のタスクだけ（決まったクラスター）。S3は `results/` の読み出しだけ
- Lambdaの配布物は、`scripts/lambda_files.txt` の部品とnumpyだけ（学習・描画の重い部品は入れない）。足りないとLambdaが起動できないので、`tests/test_lambda_package.py` が、その一覧だけで読み込めることを確かめる
- 学習のタスクは、既定のVPCのサブネットに、公開IPつきで置く（入ってくる通信は、受けない）

## 学習の実行（コンテナ。#142）
依頼を受け付けたあと、ECS Fargate Spot のコンテナが、`python -m toio_racer.jobs worker --training-id <ID>` で動く。

1. ジョブ（DynamoDB）を読む。依頼の内容は、コンテナへは渡さない（ジョブIDだけを渡す）
2. 学習する。元のモデル（`parent_model_id`）があれば、S3の `models/<元のID>/model.zip` から続きを学習する
3. モデルを、S3の `models/<ID>/model.zip` へ置く
4. 固定コース（今の版）と、検証用のコースで計測する。学習の画面と、トップページの再生は、同じ計測（`measure_fixed`）を使う
5. 走行データを、S3の `results/<ID>/laps.json` へ置く（`GET /trainings/{id}/laps` がここを読む）
6. 成績（固定コースのタイム・検証）を、ジョブへ書いて、`COMPLETED` にする

- 進み具合は、学習の分が95%まで。計測と保存が終わるまで、100%にしない
- 制限時間（`max_seconds`）に達したときは、`BUDGET_EXCEEDED` で終わる。走行データは置かない
- Spotの中断（SIGTERM）は、`FAILED`（「もう一度、学習を始めてください」）で終わる。自動の再実行は、まだ無い
- 学習のイメージは、`.github/workflows/train-image.yml` が、mainへ入ったときに、ECR（`toio-lab-train:latest`）へ登録する
- 学習の起動（`TrainingStart`）は、**初回の実際の学習を、利用者が承認するまで、オフのまま**にする（#25）
