# シミュレーターと学習環境（Phase 1）

実装は `toio_racer/` にある。学習はNumPyだけで動き、描画しない（ヘッドレス）。

## 座標・単位

- 座標はtoioの位置情報と同じ単位（unit）。時間は秒
- 角度は数学の標準（x軸が0、反時計回りが正）。実機の角度表現への変換はPhase 5のハードウェア層で行う
- 車両の既定値は仮置き。実機のキャリブレーションで更新する

| 項目 | 既定値 | 場所 |
| --- | --- | --- |
| 車輪間距離 | 26 unit | `VehicleParams.wheel_base` |
| 最大車輪速度 | 100 unit/s | `VehicleParams.max_speed` |
| 制御周期 | 0.05 s（20 Hz） | `RacingEnv(dt=...)` |
| モーター遅れ | 0（無効） | `VehicleParams.motor_lag` |

## コース

- 中心線とコース幅で表す（`simulator/track.py`）
- JSONで保存・読み込みできる。`closed` で周回コースかを指定する（省略時は開いたコース）
- 内部では5 unit間隔に再サンプリングし、弧長 `s` で扱う

### ランダム生成（`simulator/generator.py`）

- 極座標の半径をフーリエ級数で揺らした閉曲線を作る。縦横比と複雑さもランダム化する
- 次の検査に通ったものだけを使う
  - 最小曲率半径 ≥ コース幅 × 0.8
  - 離れた区間どうしの中心線間距離 ≥ コース幅 × 1.15
- 同じシードは常に同じコースになる
- マット（約410 unit四方）に収まるよう、寸法は360 unit以下に収める

| 区分 | シード範囲 |
| --- | --- |
| Training | 0〜9999 |
| Validation | 10000〜10999 |
| Test | 20000〜20999 |

未対応: Oval / S字 / Hairpin / Chicane といった型を指定した生成。現状は1種類の生成器で、複雑さを連続的に変えている。

## 観測・行動・報酬

観測は13次元で、すべて -1〜1 に正規化する（`environment/observation.py`）。

| 次元 | 内容 |
| --- | --- |
| 0 | lateral_error: 中心線からの距離 ÷ コース半幅（左が正） |
| 1 | heading_error: コース方向 − 車両の向き（÷ π） |
| 2 | speed: 前進速度 ÷ 最大速度 |
| 3〜12 | 中心線上の前方 20 / 40 / 60 / 80 / 120 unit の点を、車両座標系の(x, y)で表したもの（÷ 150） |

- 「前方20地点」などは、中心線に沿った距離（unit）として実装した
- 絶対座標は使わない。現在位置から見た相対形状だけを渡す
- 行動は `[left, right]`、各 -1.0〜1.0
- 報酬の式と既定の重みは `environment/reward.py` を参照（`RewardConfig` で変更できる）
- 終了条件: 一周の完走 / コースアウト（中心線から半幅を超える）。最大ステップ数で打ち切る
- スタート位置はコース上のランダムな点で、横ずれと向きの揺らぎも加える（評価時は固定）

## 固定コース（ベンチマーク）

モデルのタイムを公平に比べるため、固定のコース5本で計測する（`toio_racer/benchmark.py`）。

| ID | 表示名 | 難易度 |
| --- | --- | --- |
| easy-1 / easy-2 | 易しい1 / 2 | 易しい |
| standard-1 / standard-2 | 標準1 / 2 | 標準 |
| hard-1 | 難しい1 | 難しい |

- 難易度の指標は「最小曲率半径 ÷ コース幅」。小さいほど難しい
- Testのシード（20000以降）から選んだ。学習には一度も使わない
- コースの形そのものを `app/results/benchmark_v1.json` に保存して固定している
- 内容を変えるときは `v2` など新しい版にして、古い結果と混ぜない（テストで不変性を確認している）
- 計測は固定スタート・決定的な方策で行う。何度走らせても同じタイムになる
- 順位は「完走数が多い順、同数なら完走したコースの合計タイムが短い順」とする。未完走は「未完走」と表示する

## 結果の保存と振り返り

学習結果は `app/results/` に保存する。GitHub Pagesでそのまま公開され、スマホで振り返れる。

```text
app/results/
├── index.json            実行の一覧（名前・日時・学習設定・コース別タイム）
├── benchmark_v1.json     固定コース
└── <run_id>/
    ├── model.zip         学習済みモデル
    └── laps.json         固定コース別の走行軌跡（アプリで再生する）
```

```bash
# 学習して、固定コースで計測し、結果を保存する
python -m toio_racer.learning.train --timesteps 200000 --name my_racer --publish
# 報酬の重みを変えて学習する（複数指定可）
python -m toio_racer.learning.train --timesteps 200000 --name my_speed --reward speed=0.5 --publish
# 既存のモデルや、基準（Pure Pursuit）を登録する
python -m toio_racer.learning.results --model models/my_racer/model.zip --name my_racer
python -m toio_racer.learning.results --baseline
```

保存先は今のところリポジトリ内。AWSへの移行（#4）で、S3に変える。

## マシンの見た目

実物のtoioに合わせ、白い四角に、進行方向を示す小さな三角の印を付けている（アプリ・Pygameの両方）。

## Pure Pursuit（`controller/pure_pursuit.py`）

コース上の少し先の点を追う従来方式。強化学習の比較基準に使う。
検証コース60本をすべて完走する（平均15秒）。

## 使い方

```bash
pip install -r requirements.txt

# テスト
pytest

# 学習（ヘッドレス・CPU）。models/<name>/ にモデルとmeta.jsonが保存される
python -m toio_racer.learning.train --timesteps 200000 --name my_racer

# 評価（Pure Pursuitと学習済みモデルを、学習に使っていないTestコースで比較）
python -m toio_racer.learning.evaluate --split test --n 50 --model models/my_racer/model.zip
```

`--resume-from models/my_racer/model.zip` で継続学習できる。

## 既知の制限

- 物理は単純な差動二輪のみ。滑り・遅延・誤差は未実装（Phase 5以降のDomain Randomizationで追加する）
- 手動運転用のUIは未実装。描画（`simulator/renderer.py`）は `render_mode` で使える
- 行動は連続値のまま。実機に合わせた選択式の操作は #20 で扱う
- 評価の完走率は、固定スタート位置からの一周で計測している
