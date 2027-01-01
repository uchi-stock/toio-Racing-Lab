# テストとカバレッジ

モダナイズ（#194）の、テストの観点をまとめる。フロントエンドは #195、バックエンドは #201 である。

## 方針

- 閾値は、実測より少し下に置く。落ち続けないようにするためである。段階的に上げる
- 計測の対象は、ソースの**全ファイル**にする。テストの無いファイルも、0%として集計に出す
- 確認は、設定ファイルでなく、CIの実行ログで行う。該当のステップが、skippedになっていないことを見る
- 学習（PPO）は、CIで動かさない。費用が出るためである（#25）

## フロントエンド（`frontend/`）

| 項目 | 内容 |
|---|---|
| テスト | vitest と Testing Library |
| 計測の範囲 | `src` 配下の全ソース（ts・tsx・js・jsx）。`vite.config.ts` の `test.coverage.include` |
| 閾値 | 80%。行・文・分岐・関数の4つとも。`ci.yml` の `coverage_threshold` |
| 未計測のファイル | あればCIが失敗する（`coverage_unmeasured_mode: "fail"`） |
| 実測（2026-12-23） | 行95%・文92%・分岐84%・関数91% |

詳しくは、[`frontend.md`](frontend.md)の「単体テストとカバレッジ」を参照する。

## 画面のE2E（`frontend/e2e/`、#192）

| 項目 | 内容 |
|---|---|
| テスト | Playwright。`npm run test:e2e`。スマホ幅（390×844）のChromium |
| 動かす場所 | PRのCI（`ci.yml` の `enable_e2e_test`）。ビルドした画面を、`vite preview` で配って確かめる |
| 確かめる内容 | プレビュー・情報・走行結果・学習（ログイン前）・手動運転・PWA（圏外）。エラー・取得失敗が無いことも、全てで確かめる |
| 押せる要素の高さ | `tap-size.spec.ts`（#625）。ログイン前に見える全画面で、ボタン・リンク・再生位置のバー・選択肢の高さが、44px以上であることを確かめる。幅は、測らない（走行履歴の表のタイムは、コースの数だけ列が狭くなる） |
| スクリーンショット | プレビュー・情報・走行結果・学習・手動運転を撮る。共通CIが、PRのコメントへ画像で出す（スマホで見られる） |
| つながない先 | 学習・AWS（#25）。ログインは、無効のビルドで確かめる |
| 公開後の確認 | `scripts/e2e-hosting.js` が、公開URLに対して動く。本番の確認として、残している |

手元で動かすとき、Chromiumの場所が違う環境では、`E2E_CHROMIUM_PATH` で指定する。

## lint（`frontend/`、#210）

| 項目 | 内容 |
|---|---|
| 道具 | ESLint 9（flat config）。`frontend/eslint.config.js` |
| ルール | 規約の必須ルール（`complexity`・`max-lines`・`no-unused-vars`・`sonarjs/*`）、`jsx-a11y`、`react-hooks` |
| 重要度 | 全てのルールが error。`npm run lint` は `--max-warnings 0`（警告は持たない） |
| 現状（2026-12-23） | 警告0件・エラー0件（81件から、4回に分けて減らした） |
| 画面の作り方 | 長い画面は、部品と hook に分ける（例: `TrainForm.tsx`・`Play.tsx` の `useGameLoop`）。テストの関数の長さは、見ない |
| `fetch` の直接呼び出し | API層（`lib/auth.ts`・`lib/data.ts`・`lib/training.ts`）・dev-standards由来のコピー（`pwa/`）・テストだけで許す。画面・hookは、API層の関数を使う |
| TypeScript | 6.0系に保留する。7系では、typescript-eslint が起動しない |

減らしながら、error へ上げる。最後に、`--max-warnings 0` にする。

## コードの重複（jscpd、#218）

| 項目 | 内容 |
|---|---|
| 対象 | JavaScript・TypeScript。テスト・E2E・生成物は除く。共通PWAファイルのコピーは、含まれる |
| しきい値 | 5%（標準の目標値）。超えるとCIが失敗する |
| 現状（2026-12-23） | 4.82%（85ファイル・6,469行のうち312行・5件）。すべて、dev-standardsの共通PWAファイル（`sw.js` など）を、コピーしたもの |
| 対象外 | Python（`toio_racer/`）。共通CIのjscpdは、JavaScript・TypeScriptだけを見る |

重複の実体は、共通CIがsubmoduleを取得しないため、symlinkにできず、コピーしたPWAのファイルである。新しい重複を足すと、5%を超えて失敗する（余裕は約0.2ポイント）。

## ドキュメントの文章（textlint、#214）

| 項目 | 内容 |
|---|---|
| 道具 | textlint（共有設定。`textlint.config.cjs` と `textlint-rules/` は、dev-standardsへのsymlink） |
| 対象 | `docs/*.md`・`README.md`・`CLAUDE.md` |
| 主なルール | 1文は100字まで・文末は句点・冗長な表現の禁止・ファイルは実効200行まで・文書名はリンクにする |
| 現状（2026-12-23） | 違反0件 |

長くなった文書は、話題ごとに別の文書へ分ける。分けたら、READMEの目次に足す。

## バックエンド（`toio_racer/`、Python）

| 項目 | 内容 |
|---|---|
| テスト | pytest（`tests/`） |
| 計測の範囲 | `toio_racer` 配下の全ファイル（`--cov=toio_racer`） |
| 閾値 | 85%（`--cov-fail-under=85`）。ルートの `package.json` の `test` に書いている |
| 実測（2026-12-23） | 全体で90% |
| 共通CIとの違い | 共通CIの閾値は、JS向けである。Pythonは、pytest-cov 自身の閾値で守る（dev-standards#1934） |

### 薄いところと、その理由

- `learning/train.py`（約46%）と `learning/results.py`（約57%）: PPOの学習を動かす部分である。費用の方針（#25）により、CIでは動かさない
- `jobs/__main__.py`・`jobs/worker.py`: AWSへの保存・実行の入口である

## 計測の見方（CIのログ）

- フロントエンド: ジョブ「単体 (frontend)」の、ステップ「カバレッジ閾値を確認する」
- バックエンド: ジョブ「単体 (ルート)」の、ステップ「テストを実行する」。ログに「Required test coverage of 85% reached」と出る
