# 画面（フロントエンド）の構成（#51）

画面は、標準構成の React 19 + Vite + TypeScript + Bootstrap 5.3 に、**1画面ずつ**移している。
標準の考え方は、`dev-standards/docs/frontend/client-only-vite-spa-pattern/README.md` を参照する。

## 移行の状況

| 画面 | 場所 | 状態 |
| --- | --- | --- |
| プレビュー（`/`） | `frontend/src/Preview.tsx` | 移した |
| コースとモデルの情報（`info.html`） | `frontend/src/Info.tsx` | 移した（プレビューの下から、別画面に分けた。#74） |
| 走行結果（`results.html`。旧タイム表＋旧学習結果。#175） | `frontend/src/Results.tsx`・`RunCard.tsx` | 移した（版の切り替え・強調・未完走の表示・プレビューへのリンクは、以前と同じ。#51） |
| 手動運転（`play.html`） | `frontend/src/Play.tsx` | 移した（ゲームの計算は `lib/play.ts` に切り出した。パッド・キーボード・自己ベスト・ゴーストは、以前と同じ。#51） |
| toioとの接続・確認用（`toio.html`） | `frontend/src/Toio.tsx` | 追加（#174）。接続の状態・位置の読み取り・座標。ログイン不要。詳しくは [docs/toio-ble.md](toio-ble.md) |
| 学習（`train.html`） | `frontend/src/Train.tsx` | 追加（#143）。設定・学習開始・結果のタイム・シミュレーター。API呼び出しは `lib/training.ts`。ログインが要る（[docs/training-api.md](training-api.md)） |
| 公道モード（`urban.html`） | `frontend/src/Urban.tsx` | 追加（#172）。信号機が1つの一本道の再生。ログイン不要。仕様は、[公道モード](urban-mode.md) |

全ての画面が、Reactである。画面のあいだの移動は、通常のリンクで、アドレスの形（`?v=&course=&model=`）も、そのまま使える。

全画面の見出しの下に、[はじめての方へ](getting-started.md)を新しいタブで開くリンクがある（`src/Shell.tsx`。#682）。

## 横向きの全画面（#664）

スマホを横向きにすると、プレビューの盤面が、画面全体に広がる。

- 条件は、`@media (orientation: landscape) and (max-height: 500px)`。縦向きに戻すと、元の並びに戻る
- Fullscreen API は使わない。iPhone の Safari は、動画以外の要素に使えないため、CSSだけで実現する（`styles.css`）
- 見出し・タブ・説明・コースとモデルの選択は、隠れる。プレビューの画面は、`.preview-screen` で包み、そこから隠す
- 最小の操作だけが、画面の隅に重なって残る。どちらも、半透明で、押せる高さは44px以上
  - 再生・一時停止は、左下
  - コースの切り替えは、右側
- 向きが変わると、`resize` で、キャンバスの大きさと描画が更新される（`ReplayPlayer`）
- 対象は、プレビューだけ。学習結果のシミュレーターなど、ほかの画面は、変わらない

## 他のアプリの紹介（#669）

全画面の一番下に、「遊び・ゲームのアプリ一覧を見る →」のリンクがある（`src/Shell.tsx`）。

- リンクの先は、ハブページの「遊び・ゲーム」の一覧（`https://bamiyanapp.github.io/dev-standards/#play`）
- URLは手で書かない。共通部品 `OtherApps` に `category="play"` を渡して作る
- `src/shared/OtherApps.jsx` は、dev-standards の `shared/ui/OtherApps.jsx` のコピー
  - `pwa/` と同じ。共通CI・配信が submodule を取得しないため
  - `OtherApps.d.ts` は、toio の型定義
- 押せる高さ（44px以上）は、`styles.css` の `.other-apps a` で決める

## リンク共有（#681）

全画面の見出しの行の右端に、共有のボタンがある。押すと、モーダルに、今の画面のアドレス・「コピー」・QRコードが出る。

- 共有するのは、今開いている画面のアドレス。コース・AIの選択を含む。アドレスは、ボタンを押したときに読む
- アドレスに残すのは、画面の選択のパラメータだけ（`lib/share.ts` の `SHARED_PARAMS`）。トークン・メールなどは、共有しない。画面のパラメータを増やすときは、ここにも足す
- コピーできないときは、アドレスの欄が選ばれる。長押しで、コピーできる
- QRコードは、画面の中で描く（`src/QrCode.tsx`）。アドレスを、外部のサービスへ送らない。ライブラリは、dev-standards の共有部品と同じ `qrcode.react`
- 走行履歴の詳細を開いている間は、詳細が画面に重なるため、このボタンは押せない。閉じると `run=` が消えるため、詳細のアドレスは、このボタンでは共有できない

## ディレクトリ

```text
frontend/
├── index.html            プレビュー（React）の入口
├── info.html             コースとモデルの情報（React）の入口
├── results.html          走行結果（React）の入口。runs.html は、そこへ移る案内だけ
├── play.html             手動運転（React）の入口
├── train.html            学習（React）の入口
├── toio.html             toioとの接続・確認用（React）の入口
├── urban.html            公道モード（React）の入口
├── vite.config.ts        公開ディレクトリは ../app（結果のデータ・印刷PDF・アイコン）
└── src/
    ├── Preview.tsx       プレビュー画面（コース・モデルの選択、再生）。バージョンと更新日時（日本時間）を出す
    ├── Info.tsx          コースとモデルの情報。プレビューで選んだコース・モデルを、アドレスで引き継ぐ。コース・印刷用PDF（コースごとのカードに、ボタンで並ぶ。現在の版には鈴鹿南コースも含め、リンクは新規タブで開く。#510）・モデル・検証の成績に、区切って出す（#275）。戻るリンクは無い（上のタブで戻る）
    ├── Modal.tsx         共通のモーダル（下から出るシート）。Esc・外側のタップで閉じ、後ろのスクロールを止め、Tabを中に閉じ込める。クラス名は、Bootstrap の .modal とぶつからないよう sheet
    ├── useCloudRuns.ts   ログイン中、自分のクラウド学習を読む（#250）。lib/cloudRuns.ts が、学習のジョブを表の行に変える
    ├── ResultsHelp.tsx   走行結果の❓のボタンと、説明のモーダル（見かた・この版のコース）。説明は、画面の上に常には出さない（#225）
    ├── Results.tsx       走行結果（表・見出しでの並べ替え・種類の絞り込み・基準との差・詳細のモーダル）。lib/results.ts に、説明文・表示・最速の判定。lib/runs.ts に、並べ替え・比較
    ├── Play.tsx          手動運転。lib/play.ts に、走行・コースアウト・ゴール・結果の文面の計算（画面に依存しない）
    ├── Train.tsx         学習画面。lib/training.ts に、APIの呼び出し・設定から依頼への変換・表示の整形・結果から入力を作る formFromRun
    ├── TrainImport.tsx   アドレスの ?from=<結果のid>&v=<版> の設定を、入力に入れる（#234）
    ├── TrainSimilar.tsx  似た過去の結果と、同じ設定の注意（#335）。近さの計算は lib/similarRuns.ts
    ├── ReplayPlayer.tsx  走行の再生（キャンバス・再生位置・速さ・再生ボタン）。プレビューと学習画面で共用する
    ├── Shell.tsx         見出しとタブ（画面共通）
    ├── shared/           dev-standards の共通部品のコピー（`OtherApps.jsx`。#669）
    ├── ShareButton.tsx   見出しの行の共有のボタンとモーダル（#681）。QrCode.tsx がQRコードを描く。lib/share.ts に、共有するアドレスとコピー
    ├── lib/data.ts       結果とコースの読み込み、アドレスから選択を決める
    ├── lib/format.ts     日時を日本時間（JST）に固定して表す
    ├── lib/version.ts    ビルド時に埋め込んだ、バージョンと更新日時
    ├── lib/course.ts     コースの描画（縁・路面・縁石・スタート線・マシン・軌跡）と、座標の変換
    ├── lib/query.ts      アドレスの形・版（v1〜v9・k1・k2）の扱い
    └── lib/types.ts      Pythonが書き出す結果データの型
```

- `app/` は、Pythonが結果（`results/`）と印刷PDF（`print/`）を書き出す場所でもある。ビルドは、`app/` を公開ディレクトリとして `frontend/dist/` へ、そのままコピーする
- `vite.config.ts` は、dev-standards の共通設定（`createViteConfig.js`）と同じ内容を、直接書いている。共通CIのテストと配信workflowは、submodule を取得しないため、そこを読むと設定を読み込めない。共通設定が変わったら、見直す
- バージョンは、ルートの `package.json` の `version`（semantic-release が更新する。#53）を、ビルド時に埋め込む。更新日時は、ビルドした時刻
- 日時は、端末の設定に依らず、日本時間（JST）に固定して出す
- ルートの画面は React なので、`app/index.html` は置かない（同名の出力と衝突するため。`tests/test_hosting.py` が守る）

## プレビューのコースと版（#452・#688）

版は、アドレスの `?v=` で決まる。プレビューと手動運転のコース一覧は、`lib/data.ts` の `previewCourses` が決める。

| 画面 | コース | 結果の一覧と走行 |
| --- | --- | --- |
| メイン（`?v=v9`。指定なしも同じ） | 富士・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・モビリティリゾートもてぎの5本 | v9。鈴鹿南・筑波・もてぎの走行は、コース集（k2） |
| アーカイブ（`?v=k2`・`?v=v7`） | オーバル・教習所の2本 | v7 |
| 旧版（`?v=v1`〜`v6`・`v8`） | その版のコースのまま | その版 |

- コース選択の下の「アーカイブを見る →」「← 固定コースに戻る」で、メインとアーカイブを行き来する
- 走行履歴の表と詳細のタイムは、プレビューで再生できる組み合わせだけが、押せる（`isPlayable`）。v7の富士は、数字だけを出す
- 未計測のモデルの「これまでの走り（v7）を見る」は、オーバル・教習所でだけ出す
- メイン（v9）の合計は、走行履歴の表と同じ5コースで数える（#632）。AI最速と、初めに見せるモデルは、この合計で選ぶ
- 古いアドレスは、プレビューと手動運転で、メイン（`?v=v9`）の同じコース・同じモデルへ、自動で移る（#631）
  - 対象は、アーカイブのコース以外を指すもの。例は、`?v=k2&course=suzuka-south`
  - 実装は、`lib/query.ts` の `legacyCourseRedirect`・`redirectLegacyCourse`
  - 情報の画面の `?v=k2` は、移さない。コース集の走行データと印刷用PDFの置き場だから
- 学習結果のシミュレーターは、v7で評価した過去の学習を、富士を含む3コースのまま出す
- プレビューの再生は、ループする（#679）
  - 最後まで再生すると、約1秒（`LOOP_PAUSE_MS`）ゴールの位置で止め、スタートへ戻って繰り返す
  - 一時停止中、シークバーで最後まで送ったときは、止まったまま（ループしない）
  - ループは、`ReplayPlayer` の `loop` で決まる。渡すのはプレビューだけで、シミュレーターは、最後で止まる

## 開発・確認

```bash
cd frontend
npm ci
npm test          # vitest（描画の計算・アドレス・画面の動き）
npm run build     # frontend/dist/ に出力
```

- 配信は、`frontend/` をビルドして `frontend/dist/` を S3 へ送る（[`hosting.md`](hosting.md)）
- 公開URLでの動作確認（12項目）は、`scripts/e2e-hosting.js`。移行の前後で、同じ確認が通る
- 共通CIは、`packages` の `frontend` で、vitest を実行する

## 単体テストとカバレッジ（#195）

- テストは、vitest と Testing Library。`npm test` が、カバレッジつきで実行する
- カバレッジの計測対象は、`src` 配下の全ソース（`vite.config.ts` の `test.coverage.include`）。テストの無いファイルも、0%として集計に出る
- CIの閾値は、`ci.yml` の `coverage_threshold: 80`。行・文・分岐・関数の4つの指標が、すべて80%以上であること
- 未計測のファイルがあるとき、CIは失敗する（`coverage_unmeasured_mode: "fail"`）
- 実測（2026-12-23）は、行95%・文92%・分岐84%・関数91%。閾値は、段階的に上げる
- 画面ごとの入口（`main*.tsx`）は、`entries.test.tsx` が、`#root` へ画面が出ることを確かめる
- 描画（`lib/course.ts`）は、呼び出しを記録する偽のキャンバスで確かめる（jsdomには、描く機能が無い）

## 標準構成の導入状況

- PWAの更新の反映・ローディング・アイコンは、標準パターンへ置き換え済み（#52）。更新の通知は `src/pwa/UpdateNotifier.jsx` が出す
- lintは、ESLint・sonarjs・jsx-a11yを入れ（#210）、警告を0件にして全ルールをerrorへ上げた（#213）。`npm run lint` は `--max-warnings 0` で実行する
- フォントは、かるたと同じ「M PLUS Rounded 1c」をセルフホストする（#498）。CSSは、dev-standardsの共通テーマ（`shared/ui`）を踏襲する（#499）
