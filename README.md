# toio AI Racing Lab

toioを使った自律走行AIの開発・学習・競技プラットフォーム。

他のアプリは、[ハブページ](https://bamiyanapp.github.io/dev-standards/)から見られる。

> 自分で作ったAIが、現実の世界で走る。

**初めての方へ**: 「toioとは何か」「何ができるか」「最初の一歩」は、[はじめての方へ](docs/getting-started.md)を読む。

## なぜ作るのか

- AWS DeepRacerのような機械学習の面白さを、手元の実物のtoioで体験できるようにする
- 学習はAWSクラウドで実行し、操作はスマートフォンだけで完結させる
- プログラミング教育の次として、AIを作る・育てる体験を試す。人が走行ルールを書かず、AIに試行錯誤させて学習させる

くわしくは、[インセプションデッキ](docs/inception-deck.md)を参照する。

## 現在の状況

Phase 1（ローカル開発, #3）を実装済み。

- 差動二輪シミュレーター、ランダムコース生成、Pure Pursuit、Gymnasium環境、PPO学習（ヘッドレス）
- 学習に使っていないコースでも完走できることをテストで確認済み
- 学習1回の計算時間・費用の見積もりは [docs/benchmark-phase1.md](docs/benchmark-phase1.md)
- 固定コース5本での同条件のタイム計測と、結果の保存・振り返り（スマホアプリ）
- アプリ（S3 + CloudFront）: https://d30ikm157go1ne.cloudfront.net/
  - 旧URL（[GitHub Pages](https://uchi-stock.github.io/toio-Racing-Lab/)）は、新URLへのリンクだけの案内ページ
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
- ログイン後の自動確認（確認専用の系統。公開のたびに、学習の依頼から結果の表示まで確かめる）は [docs/login-verification.md](docs/login-verification.md)
- 実機のtoioとのBLE接続・位置の取得（確認用の画面）は [docs/toio-ble.md](docs/toio-ble.md)
- 技術構成の判断（標準構成との差と、理由・見直す条件）は [docs/tech-stack.md](docs/tech-stack.md)
- 構成（アーキテクチャ。クラウド学習・処理フロー・コスト・ジョブ状態・機能領域）は [docs/architecture.md](docs/architecture.md)
- ユーザーカスタマイズ（報酬の重み・学習パラメータ・モデルのバージョン管理）は [docs/customization.md](docs/customization.md)
- コースの印刷（実寸のPDF・位置情報のIDパターン）は [docs/simulator-print.md](docs/simulator-print.md)
- 固定コース v4〜v8（現在の標準はv8。オーバル・富士スピードウェイ・鈴鹿サーキットの3本。教習所を含むv7は、アーカイブ）は [docs/simulator-fixed-courses.md](docs/simulator-fixed-courses.md)
- 国内のカートコース集（実在のコースの形を、A3に収まるよう簡略化したもの。調べたコースの一覧・作り方・画像の扱い）は [docs/kart-courses.md](docs/kart-courses.md)
- テストとカバレッジ（閾値・計測の範囲・見方）は [docs/testing.md](docs/testing.md)
- 学習の依頼API・学習画面（アプリから学習を始める。予算・1日の回数の上限）は [docs/training-api.md](docs/training-api.md)

```bash
pip install -r requirements.txt
pytest
python -m toio_racer.learning.train --timesteps 200000 --name my_racer
python -m toio_racer.learning.evaluate --split test --n 50 --model models/my_racer/model.zip
```

## 構成（アーキテクチャ）

学習はAWSクラウド（ECS Fargate）、操作はスマホのWebアプリ（S3 + CloudFront）で行う。
3つの機能領域（Racing Simulator・AI Garage・Racing Community）と、処理フロー・コスト・ジョブ状態は、[docs/architecture.md](docs/architecture.md)を参照する。

## ドキュメント一覧

設計・仕様は、`docs/` にある。次の表から探す。

| 分類 | ドキュメント | 内容 |
|---|---|---|
| はじめに | [はじめての方へ](docs/getting-started.md) | toioとは何か・このアプリでできること・最初の一歩・用語 |
|  | [インセプションデッキ](docs/inception-deck.md) | なぜ作るのか・提供する体験・やらないこと・技術構成・守るべき原則 |
|  | [ロードマップ・評価指標・MVP](docs/roadmap-and-evaluation.md) | Pure Pursuitとの比較・評価指標・MVPの定義・開発ロードマップ・将来像 |
|  | [構成（アーキテクチャ）](docs/architecture.md) | クラウド学習とスマホアプリの構成・処理フロー・コスト・ジョブ状態 |
|  | [ディレクトリ構成](docs/directory-structure.md) | リポジトリのディレクトリ構成 |
| シミュレーターと学習 | [コース設計](docs/course-design.md) | コースデータ・コース生成・未知コースへの対応 |
|  | [シミュレーターの設計](docs/simulator-design.md) | 技術構成・車両の物理モデル・画面と操作 |
|  | [シミュレーターと学習環境](docs/simulator.md)・[車両の慣性](docs/simulator-inertia.md) | 座標・単位・操作・観測・報酬・結果の保存・慣性 |
|  | [強化学習の設計](docs/reinforcement-learning-design.md) | アルゴリズム・観測・行動・報酬 |
|  | [先読みを動的に変えるPure Pursuit](docs/adaptive-pure-pursuit.md) | Adaptive Pure Pursuitの段階と結果 |
|  | [固定コース v4〜v8](docs/simulator-fixed-courses.md) | 比較用の固定コースの定義 |
|  | [先読み減速が効くコースの形](docs/brake-window-exploration.md) | 先読み減速（`brake_window`）が、どんな形・車で効くかの調査 |
|  | [国内のカートコース集](docs/kart-courses.md) | 実在のカートコースの形と作り方 |
|  | [公道モード](docs/urban-mode.md) | 信号機のある道を、交通ルールを守って走る（第1弾: 信号機1つの一本道。第2弾: 十字路1つと、進路の選択） |
|  | [迷路モード](docs/maze-mode.md) | 印刷した迷路の上を、条件プログラムで自動走行する（壁は止まるパターン、通路はまっすぐ進むパターン） |
|  | [コースの印刷](docs/simulator-print.md) | A3での印刷と確認 |
|  | [Phase 1 ベンチマーク](docs/benchmark-phase1.md) | 計算時間と費用の見積もり |
| ユーザーの機能 | [ユーザーカスタマイズ](docs/customization.md) | 報酬の重み・学習パラメータ・モデルの管理 |
|  | [AI Garage・競技機能](docs/garage-and-competition.md) | マシン管理・学習画面・A/B比較・競技とランキング |
| アプリとクラウド | [画面（フロントエンド）の構成](docs/frontend.md) | 画面の作り・ビルド・PWA |
|  | [画面の配信](docs/hosting.md) | S3とCloudFrontでの配信 |
|  | [学習の依頼API](docs/training-api.md) | 学習の依頼・結果・費用の上限 |
|  | [AWS学習基盤](docs/aws-infra.md) | 学習ジョブの実行基盤 |
|  | [ログイン](docs/login.md) | Googleアカウントでのログインと、利用記録 |
|  | [ログイン後の自動確認](docs/login-verification.md) | 確認専用の系統と、ブラウザでの確認 |
|  | [技術構成の判断](docs/tech-stack.md) | 標準構成との比較と、判断の記録 |
|  | [テストとカバレッジ](docs/testing.md) | テストの種類と、品質の基準 |
|  | [`@claude`で作業を頼む](docs/claude-mention.md) | スマホから、Issueのコメントで、Claudeに作業を頼む |
| 実機のtoio | [実機toio連携の設計](docs/real-toio-design.md) | 共通インターフェース・実機制御・安全制御 |
|  | [toioとのBLE接続](docs/toio-ble.md) | BLE接続と位置の取得 |
|  | [実機toioのリモコン遊びのデータ](docs/remote-play.md) | コースの形にスピン・光るの指示を付けた設定ファイル（#290） |
|  | [toioの実寸・仕様](docs/toio-specs.md) | 本体の大きさ・位置情報・公式の仕様（出典つき） |
