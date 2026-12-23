# toio AI Racing Lab

toioを使った自律走行AIの開発・学習・競技プラットフォーム。

> 自分で作ったAIが、現実の世界で走る。

## 現在の状況

Phase 1（ローカル開発, #3）を実装済み。

- 差動二輪シミュレーター、ランダムコース生成、Pure Pursuit、Gymnasium環境、PPO学習（ヘッドレス）
- 学習に使っていないコースでも完走できることをテストで確認済み
- 学習1回の計算時間・費用の見積もりは [docs/benchmark-phase1.md](docs/benchmark-phase1.md)
- 固定コース5本での同条件のタイム計測と、結果の保存・振り返り（スマホアプリ）
- アプリ（S3 + CloudFront）: https://d30ikm157go1ne.cloudfront.net/
  - 旧URL（GitHub Pages: https://uchi-stock.github.io/toio-Racing-Lab/）は、新URLへのリンクだけの案内ページ
- 選択式の操作（実機相当）、反応の速さ（人間並み）、学習回数の上限
- 固定コース（v3）は、A4横1枚に実寸で収まる。toio本体・速さも、公式の仕様どおり（実寸）。印刷用のPDF（A4実寸、A3マット版。どちらも1枚）を、アプリから取得できる。発注や印刷は、ユーザーが自分で行う
- 自分で走ってAIと勝負する画面（アプリの「自分で走って、AIと勝負する」）
- 仕様・使い方は [docs/simulator.md](docs/simulator.md)
- AWS学習基盤（作成中）は [docs/aws-infra.md](docs/aws-infra.md)
- toio の実寸・仕様（出典つき）は [docs/toio-specs.md](docs/toio-specs.md)
- 画面の配信（S3 + CloudFront）は [docs/hosting.md](docs/hosting.md)
- 画面（フロントエンド）の構成と、React への移行の状況は [docs/frontend.md](docs/frontend.md)
- 先読みを動的に変えるPure Pursuit（第三の種別。学習なし）は [docs/adaptive-pure-pursuit.md](docs/adaptive-pure-pursuit.md)
- ログイン（Googleアカウント。ログイン前は、再生と閲覧だけ）は [docs/login.md](docs/login.md)
- 技術構成の判断（標準構成との差と、理由・見直す条件）は [docs/tech-stack.md](docs/tech-stack.md)
- テストとカバレッジ（閾値・計測の範囲・見方）は [docs/testing.md](docs/testing.md)
- 学習の依頼API・学習画面（アプリから学習を始める。予算・1日の回数の上限）は [docs/training-api.md](docs/training-api.md)

```bash
pip install -r requirements.txt
pytest
python -m toio_racer.learning.train --timesteps 200000 --name my_racer
python -m toio_racer.learning.evaluate --split test --n 50 --model models/my_racer/model.zip
```

## インセプションデッキ

### 1. 我々はなぜここにいるのか

- AWS DeepRacerのような機械学習の面白さを、手元の実物のtoioで体験できるようにする
- ユーザーがAIを理解し、育て、競争させる場をつくる
- 学習したAIを、実機のtoioに適用できることが最大の特徴
- 学習はAWSクラウドで実行し、操作はスマートフォンだけで完結させる

### 2. エレベーターピッチ

- 自分だけの走行AIを育てたい人向けの
- 「toio AI Racing Lab」は（スマホで操作し、学習はクラウドで走る）
- 自律走行AIの開発・学習・競技プラットフォームである
- DeepRacerと違い、学習したAIを手元のtoio実機で走らせられる
- 単なる自動走行ではなく、報酬関数や学習条件を調整してAIを育てる体験を提供する

### 3. 提供する体験

- 自分のAIドライバーを作る
- 報酬関数や学習条件を調整する
- シミュレーターで学習する
- 走行結果を分析する
- AIモデルを改良・育成する
- 実機toioで走らせる
- 他のユーザーと性能を競う

### 4. 最終目標

未知のコースにも対応できる、自律走行AIをユーザー自身が育てられる環境を実現する。

- 特定コースの座標を暗記させない
- コース形状に応じた走行判断を学習させる

### 5. やらないことリスト

初期開発（MVP）では以下を対象外とする。

- Racing Community（モデル・コース共有、ランキング、競技会）
- 競技機能（Time Attack等）とAI Driver Profile
- GPU学習（CPUでのPPO学習を基本とする）
- 実機接続（Phase 5まで着手しない）
- コース境界や白線の認識（初期は「地図あり自律走行」）

### 6. 技術構成（ご近所さん）

| 項目 | 方針 |
| --- | --- |
| 車体 | toio |
| 位置情報 | toio Position ID |
| 走行エリア | 独自toio IDマット |
| 学習の実行環境 | AWSクラウド（AWS Batch + Fargate Spot優先） |
| 操作環境 | スマホ対応Webアプリ（PWA） |
| 開発言語 | Python（学習）/ TypeScript（アプリ） |
| シミュレーター | Python / NumPy（学習はヘッドレス。Pygameはデバッグ用の描画） |
| 強化学習 | PPO |
| 学習環境 | Gymnasium |
| 学習ライブラリ | Stable-Baselines3 |
| 物理モデル | 差動二輪モデル |
| 実機通信 | BLE |
| コース情報 | JSON等のベクターデータ |

### 7. 設計上の重要事項（守るべき原則）

1. シミュレーターと実機でState/Actionのインターフェースを共通化する
2. コースの絶対座標ではなく、相対的な形状をAIに入力する
3. 学習コースと評価コースを分離し、汎化性能を測る
4. 報酬関数と学習済みモデルを別々に管理する
5. モデルのバージョン管理と再現性を確保する
6. 実機とシミュレーターの差をDomain Randomizationで吸収する
7. 実機には独立した安全制御を設ける
8. ユーザーのカスタマイズでAIの走行特性が変わることを可視化する

### 8. 最重要マイルストーン（MVP）

スマホから学習を依頼し、AWS上でPPO学習が実行され、学習済みモデルと評価結果がスマホに返ること。
これを1回あたりの学習コンピュート費用 $0.10 未満で実現する。

そのうえで、ランダム生成された複数のコースでAIを学習させる。学習に使っていないコースでも自律走行できること。

その後、ユーザーによる報酬関数のカスタマイズと、実機toioへのモデル適用を実現する。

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
6. Fargate上でシミュレーターとPPO学習を実行する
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

## コース設計

### 基本方針

- 独自toio IDマットにコースを印刷し、Position IDで車両位置を取得する
- コース形状はベクターデータで定義し、シミュレーターと実機で共用する
- Position IDは位置取得用であり、コース境界や白線は認識しない
- 初期バージョンはコースデータをAIに渡す「地図あり自律走行」とする

### コースデータ

コースは中心線とコース幅で表現する。座標系はtoioの位置情報と統一する。

```json
{
  "track_id": "track_001",
  "name": "Basic Circuit",
  "width": 60,
  "centerline": [
    [100, 100],
    [120, 100],
    [140, 105],
    [160, 115],
    [180, 130]
  ],
  "start_position": { "x": 100, "y": 100, "angle": 0 }
}
```

### コース生成

ランダムなコースを自動生成する。

- パターン: Oval / S字 / Hairpin / Chicane / 複合
- ランダム化: コース幅、カーブ半径、直線長、カーブ方向、S字間隔、全長
- 自己交差や走行不能な曲率を検査してから学習に使う

### 未知コースへの対応

| 区分 | 内容 |
| --- | --- |
| Training | ランダム生成されたコース群 |
| Validation | 学習中の性能確認用コース群 |
| Test | 学習に一度も使っていないコース群 |

## シミュレーター

### 技術構成

| 項目 | 技術 |
| --- | --- |
| 描画 | Pygame（デバッグ用。学習時は無効） |
| 物理演算 | Python / NumPy（ヘッドレス実行） |
| 車両モデル | Differential Drive |
| コース生成 | Python / SciPy |
| 強化学習環境 | Gymnasium |
| 学習 | Stable-Baselines3（CPU） |
| 可視化 | Matplotlib |

### 車両物理モデル

toioは左右のモーターを独立制御する差動二輪モデルとして扱う。
左右の車輪速度を $v_L, v_R$、車輪間距離を $b$ とする。

$$v = \frac{v_R + v_L}{2}, \quad \omega = \frac{v_R - v_L}{b}$$

$$x_{t+1} = x_t + v\cos\theta\,\Delta t$$
$$y_{t+1} = y_t + v\sin\theta\,\Delta t$$
$$\theta_{t+1} = \theta_t + \omega\,\Delta t$$

初期は単純なモデルとし、後から以下を追加する。

- 加速・減速の遅延
- 左右モーターの個体差
- 床面摩擦、旋回時の滑り
- BLE通信遅延
- 位置情報の誤差
- 制御周期の変動

### 画面と操作

- 表示: コース境界・中心線、車両の位置と向き、走行軌跡、速度、中央からの偏差、報酬、経過時間、ゴール判定
- 操作: コース選択、ランダム生成、手動・自動運転、学習開始・停止、リプレイ、速度変更、モデル切り替え

## 強化学習設計

### アルゴリズム

初期はPPOを採用する。

- 連続値のアクションを扱える
- 比較的安定した学習が期待できる
- Stable-Baselines3で実装しやすい
- DeepRacer型の学習体験に適している

将来はSACなども比較する。

### State（観測情報）

現在位置から見た相対情報とする。合計13次元で、座標は一定範囲に正規化する。

| 変数 | 内容 |
| --- | --- |
| lateral_error | 中心線からの横方向の距離 |
| heading_error | コース方向との角度差 |
| speed | 現在速度 |
| lookahead_1 | 前方20地点の相対座標 |
| lookahead_2 | 前方40地点の相対座標 |
| lookahead_3 | 前方60地点の相対座標 |
| lookahead_4 | 前方80地点の相対座標 |
| lookahead_5 | 前方120地点の相対座標 |

Lookaheadは各点の相対X,Yで表す。

### Action（行動）

実機のtoioの動きに合わせ、2つのモードを用意する（#20）。

| モード | 内容 |
| --- | --- |
| discrete（選択式・実機相当） | 用意された13種類から1つ選ぶ。1回の操作は一定時間続く |
| continuous（連続値・比較用） | 左右モーター出力を連続値（`-1.0`〜`1.0`）で指示する |

選択式の13種類は次のとおり（数値は仮置き。実機の計測で決め直す）。

- 前進: 3段階の速さ。0.2秒間まっすぐ進む（1回に進むのは20ユニット＝約28mmまで）
- 旋回: その場で左右に90度、または45度（0.2秒間）
- カーブ: 左右それぞれ3段階（ゆるい / ふつう / きつい）。0.2秒間

詳細は [docs/simulator.md](docs/simulator.md) を参照する。

### Reward（報酬）

| 評価要素 | 内容 |
| --- | --- |
| Progress | コースに沿った前進 |
| Speed | 走行速度 |
| Lateral Error | 中心線からの偏差 |
| Heading Error | 進行方向の誤差 |
| Smoothness | 操作の滑らかさ |
| Off Track | コースアウト |
| Finish | ゴール到達 |

$$R = w_p \Delta s - w_e e^2 - w_h \alpha^2 - w_a (\Delta u)^2$$

- コースアウトは大きな負の報酬、ゴール到達は大きな正の報酬とする
- 報酬の重みはユーザーがカスタマイズできる

## ユーザーカスタマイズ

本プロジェクトの重要な特徴。ユーザーがAIの性格や走行方針を設計できる。

### 初心者向け

スライダーで調整し、値を報酬関数の重みに変換する。

| パラメータ | 意味 |
| --- | --- |
| Speed | 速度重視 |
| Cornering | コーナリング性能重視 |
| Stability | 安定性重視 |
| Aggression | 限界走行・攻めの走り |

```python
reward = (
    progress_weight * progress
    + speed_weight * speed
    - deviation_weight * lateral_error**2
    - smoothness_weight * steering_delta**2
)
```

### 上級者向け

報酬関数そのものを編集できる。

```python
def reward(state):
    reward = 0
    reward += state.progress * 10
    reward += state.speed * 2
    reward -= state.lateral_error ** 2 * 0.5
    reward -= abs(state.steering_delta) * 0.3
    if state.off_track:
        return -100
    if state.finished:
        reward += 100
    return reward
```

コード実行機能を提供する場合は、サンドボックス化・実行時間制限・利用可能APIの制限を行う。

### 学習パラメータ

推奨値を初期値とし、ユーザーが変更できる。

| パラメータ | 内容 |
| --- | --- |
| Learning Rate | 学習率 |
| Batch Size | バッチサイズ |
| Entropy Coefficient | 探索の強さ |
| Gamma | 将来報酬の重み |
| Training Steps | 学習量 |

### モデルのバージョン管理

```text
My Racer
├── v1.0 Stable      安定性重視
├── v1.1 Speed       速度を強化
└── v1.2 Cornering   コーナリングを改善
```

保存する情報は次のとおり。

- モデルファイル
- 報酬関数
- 学習パラメータ
- 使用した学習コース
- 学習ステップ数
- 学習日時
- 評価結果
- 親モデルのID

再学習では、前モデルからの継続学習と新規学習を選べる。

## AI Garage

### マシン管理

マシンごとに、名前・説明・モデル・報酬関数・学習設定・バージョン・評価結果を保存する。

### 学習画面

学習進捗、累積報酬、完走率、平均走行時間、学習曲線、現在の走行状況を表示する。

### A/B比較

異なるモデルを同じコースで走らせて比較する。
変更したパラメータと性能変化の関係を確認できるようにする。

- 完走率
- 走行時間
- 平均偏差
- 最高速度
- コースアウト回数

### AI Driver Profile

走行ログからAIの特徴を分析する。

- タイプ: 速度重視型 / 安定性重視型 / コーナリング重視型 / 攻撃型 / バランス型
- 得意なコース・苦手なコースも表示する

## 競技機能（将来）

| 競技 | 評価内容 |
| --- | --- |
| Time Attack | 最速タイム |
| Precision | コース中央からの偏差 |
| Slalom | 連続カーブの攻略 |
| Endurance | 長時間の安定走行 |

- 競技ごとに評価関数を変える
- ランキング: コース別・競技別・総合・モデル別
- モデル共有: 他ユーザーのモデルを自分のtoioで走らせる。学習条件・報酬関数・評価結果も共有する

## 実機toio連携

### 共通インターフェース

```python
class RobotInterface:
    def get_observation(self): ...
    def apply_action(self, action): ...
    def stop(self): ...
```

実装は `SimulatedRobot` と `ToioRobot` の2つ。

### 実機制御の流れ

1. BLE接続
2. Position ID取得
3. 座標・角度の取得
4. 速度推定
5. State生成
6. モデル推論
7. 左右モーター指令
8. 次の位置情報取得

### 安全制御

以下の場合は停止する。実機テストは低速・広いコースから始める。

- BLE切断
- 位置情報取得不能
- コースアウト
- 異常な位置変化
- 制御タイムアウト
- ユーザーによる緊急停止

### Domain Randomization

シミュレーターと実機の差を小さくするため、学習時に以下をランダム化する。

- モーター出力差
- 摩擦
- 加速・減速特性
- 通信遅延
- 位置情報誤差
- 制御周期

## Pure Pursuitとの比較

強化学習だけでなく、従来の制御方式も実装し、強化学習の効果を定量的に評価する。

| 方式 | 内容 |
| --- | --- |
| Pure Pursuit | コース上の少し先の目標地点を追う。まずこれだけで完走させる |
| PPO | Stateから左右モーター出力を学習する |
| PPO + Pure Pursuit | Pure Pursuitを基礎に、PPOで速度や旋回特性を最適化する |

## 評価指標

特に完走率と未知コースでの性能を重視する。

| 指標 | 内容 |
| --- | --- |
| Completion Rate | 完走率 |
| Lap Time | 走行時間 |
| Lateral Error | 中心線からの平均偏差 |
| Off Track Count | コースアウト回数 |
| Max Speed | 最高速度 |
| Smoothness | 操作の滑らかさ |
| Generalization | 未知コースでの性能 |

## MVPの定義

| 項目 | MVP仕様 |
| --- | --- |
| シミュレーター | Python / NumPy（ヘッドレス）+ Pygame描画 |
| 物理モデル | 差動二輪 |
| コース | ランダム生成 |
| 制御 | Pure Pursuit / PPO |
| 学習 | PPO |
| State | 13次元の初期案 |
| Action | 左右モーター連続値 |
| 報酬 | 前進・速度・偏差・滑らかさ |
| カスタマイズ | 報酬関数の重み |
| 学習の実行 | スマホアプリ（クラウド）または設定ファイル |
| 評価 | 完走率・タイム・偏差 |
| 保存 | モデル・設定・評価結果 |

## 開発ロードマップ

| Phase | 内容 | Issue |
| --- | --- | --- |
| 1 ローカル開発 | Pygameシミュレーター、差動二輪モデル、コース生成、Pure Pursuit、PPO学習 | #3 |
| 2 AWS学習基盤 | Docker、ECR、AWS Batch、Fargate Spot、S3、DynamoDB、学習費用計測 | #4 |
| 3 スマホアプリ | React + TypeScript + PWA、Cognito認証、学習設定、ジョブ管理、進捗・結果表示、モデル履歴 | #5 |
| 4 AI Garage | 報酬関数のカスタマイズ、学習パラメータ、継続学習、モデル比較、学習リプレイ | #6 |
| 5 実機toio連携 | BLE接続、Position ID取得、モデル取得、実機推論、実機評価結果の保存 | #7 |
| 6 コミュニティ | モデル・コース共有、ランキング、競技会 | #8 |

初期の重要マイルストーンは、Phase 3までに「スマホから学習を依頼し、結果がスマホに返る」を実現すること。

## ディレクトリ構成

実装済みの部分と、予定の部分を分けて示す。

```text
toio-Racing-Lab/
├── toio_racer/
│   ├── simulator/     [済] track / generator / vehicle / renderer
│   ├── environment/   [済] racing_env / observation / reward
│   ├── learning/      [済] train / evaluate
│   ├── controller/    [済] pure_pursuit    （予定: policy / safety）
│   ├── customization/ （予定）presets / reward_editor
│   ├── garage/        （予定）model_registry / versioning
│   ├── competition/   （予定）time_attack / leaderboard
│   └── hardware/      （予定）interface / toio_ble
├── tests/             [済]
├── docs/              [済] simulator / benchmark-phase1 / aws-infra / toio-specs / hosting / frontend / login / tech-stack / testing / training-api / adaptive-pure-pursuit
├── frontend/          [一部] 画面（React + Vite + TypeScript）。プレビューを移した（docs/frontend.md）
├── app/               [済] 結果のデータ・印刷PDF・アイコン・まだ移していない画面（タイム表・手動運転）
├── api/               （予定）Lambda（学習ジョブ受付・予算検証）
├── infra/             （予定）AWS構成
├── docker/            （予定）学習用イメージ
├── .github/workflows/ （予定）CI/CD
├── pyproject.toml
└── requirements.txt
```

## プロダクトの将来像

単なる自律走行プログラムではなく、ユーザーがAIを理解し、育て、競争させるためのプラットフォームを目指す。

将来はAIモデルやコースを共有し、他のユーザーのAIを自分のtoioで走らせられるようにする。
