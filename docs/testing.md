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
