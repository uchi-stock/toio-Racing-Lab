# 実機toio連携の設計

READMEから移した内容である（#306）。内容は、移しただけで、書き換えていない。

## 共通インターフェース

```python
class RobotInterface:
    def get_observation(self): ...
    def apply_action(self, action): ...
    def stop(self): ...
```

実装は `SimulatedRobot` と `ToioRobot` の2つ。

## 実機制御の流れ

1. BLE接続
2. Position ID取得
3. 座標・角度の取得
4. 速度推定
5. State生成
6. モデル推論
7. 左右モーター指令
8. 次の位置情報取得

## 安全制御

以下の場合は停止する。実機テストは低速・広いコースから始める。

- BLE切断
- 位置情報を取得できない
- コースアウト
- 異常な位置変化
- 制御タイムアウト
- ユーザーによる緊急停止

## Domain Randomization

シミュレーターと実機の差を小さくするため、学習時に以下をランダム化する。

- モーター出力差
- 摩擦
- 加速・減速特性
- 通信遅延
- 位置情報誤差
- 制御周期
