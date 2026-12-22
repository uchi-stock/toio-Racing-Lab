# Phase 1 ベンチマーク

学習1回あたりの費用目標（$0.10未満）を見積もるための実測。実施日: 2026-12-21。

## 条件

- 学習: PPO（Stable-Baselines3、CPU）、`n_envs=4`、`n_steps=512`、`batch_size=256`、学習率 3e-4
- 報酬: 既定の `RewardConfig`
- 計測環境: 4コアのサンドボックス。`taskset -c 0` で1コアに固定し、PyTorchのスレッド数も1にした（Fargateの1 vCPUを想定）
- 学習中、全体の1/10ごとに検証コース10本で評価している。この時間も下の所要時間に含む

## 結果

| 項目 | 値 |
| --- | --- |
| シミュレーターのみ（ランダム行動） | 約11,600 steps/s |
| PPO学習 200,000 steps | 76秒（約2,600 steps/s） |

### 学習の効果（検証コース20本、固定スタート）

| 方式 | 完走率 | 平均走行時間 |
| --- | --- | --- |
| Pure Pursuit | 100% | 15.3秒 |
| PPO（200k steps） | 100% | 8.8秒 |

- 未学習のPPO・ランダム行動・停止は、完走率0%だった（Testコース50本）
- 20,000 steps学習したPPOも、学習に一度も使っていないTestコース50本を完走率100%で走った（平均走行時間 16.9秒）
- 検証コースの評価では、40,000 stepsあたりから、1エピソードの長さがほぼ一定になった

## 費用の見積もり

次の式で見積もる。単価は概算であり、Phase 2で実際のリージョン・時期の料金を確認する。

- Fargate（東京）の概算: 1 vCPU + 2 GBで、通常 約$0.06/時間。Spotは通常より大幅に安く、約$0.02/時間と仮定
- 200,000 stepsの学習（76秒）の計算費用: 通常 約$0.0013、Spot 約$0.0004
- $0.10で動かせる時間: 通常 約1.6時間、Spot 約5時間

結論: 学習そのものの計算費用は、目標の$0.10に対して十分に小さい。

## 見積もりの注意点

- 実際のFargateの1 vCPUは、このサンドボックスの1コアより遅い可能性がある。仮に3倍遅くても、200k stepsで約$0.004（通常）にとどまる
- コンテナの起動・イメージ取得・S3アップロードの時間は含まない。Phase 2で実測する
- 今のコースは「地図あり」でAIにとって易しい。報酬の工夫やDomain Randomizationで学習量が増えれば、必要なstepsも増える。モードごとのstepsは、Phase 2の実測をもとに決める（暫定: Quick 50k / Standard 200k / Deep 1M）

## 再現手順

```bash
taskset -c 0 python -m toio_racer.learning.train --timesteps 200000 --name bench200k
cat models/bench200k/meta.json
```

## ジョブの管理と、費用の概算の仕組み（#4）

`toio_racer/jobs/` に、AWSに依存しない部分を実装した。AWSへの載せ替えは、保存先と成果物の置き場所を差し替えて行う。

- 状態: QUEUED / RUNNING / CHECKPOINTING / EVALUATING / COMPLETED / FAILED / CANCELLED / BUDGET_EXCEEDED
  - 許可する遷移だけを通す。終わったジョブは動かせない
  - Spotの中断は、RUNNING から QUEUED に戻して、チェックポイントから再実行する（3回まで）
- 概算: 実行時間 = ステップ数 ÷ 1 vCPUでの速さ。費用 = 実行時間 × 時間あたりの料金（Spotの係数と、安全係数1.3を掛ける）
  - 料金・Spotの係数は仮置き。Phase 2で、AWSの請求額に合わせて直す
  - 速さは、この文書の測定値。測っていない組み合わせは、仮置き
- 予算: 概算が予算（既定 $0.10）を超えるときは、開始させず BUDGET_EXCEEDED で記録する
- 実行時間の上限: 予算から求める。超えたら、チェックポイントを残して止める
- 学習量のモード: quick 5万 / standard 20万 / deep 100万ステップ

| 条件 | 20万ステップの概算（Spot） | 通常Fargate |
| --- | --- | --- |
| 連続値 | 約$0.0004 | 約$0.0014 |
| 選択式 | 約$0.0018 | 約$0.006 |

どのモードも、予算 $0.10 より2桁ほど小さい。予算の確認が効くのは、実行時間が長いとき（上限は、Spotで約5時間）。

```
python -m toio_racer.jobs estimate --mode standard --action-mode discrete   # 概算（学習は実行しない）
python -m toio_racer.jobs run --request request.json                        # 受付から学習まで
```

Dockerイメージは `Dockerfile`。この環境ではDockerが動かないので、ビルドは GitHub Actions（`docker.yml`）で確かめる。

