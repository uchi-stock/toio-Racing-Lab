# ユーザーカスタマイズ

AIの性格や走行方針を、ユーザーが設計する仕組みを説明する。全体像は[`README.md`](../README.md)を参照する。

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

コード実行機能を提供する場合は、サンドボックス化し、実行時間と利用可能なAPIを制限する。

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
