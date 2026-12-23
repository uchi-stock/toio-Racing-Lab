"""報酬関数。

``R = w_p * Δs - w_e * e^2 - w_h * α^2 - w_a * (Δu)^2 (+ w_v * speed)``

各項は正規化した値で計算する。重みはユーザーがカスタマイズできる。
コースアウトは ``off_track_penalty`` で置き換え、ゴール到達には ``finish_bonus`` を加える。
スピンして再開する場合は、停止した時間（1秒あたり ``respawn_time_loss``）を減点する（時間のロス）。
動いている間も、時間がかかること自体を ``time_cost`` で減点する（動かないでいることが損になる）。
向きを変えているのに前に進まないこと（ハンドルを切ってばかり）は、``idle_turn`` で減点する。
境界への接近は、``edge_proximity``（両側）と ``inner_proximity``（カーブの内側。巻き込み）で、コースアウトとは別に減点する（#179）。
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

EDGE_START = 0.6  # 道幅の半分を1としたとき、中心からここまでは、境界に近いとは見なさない（これを超えた分だけ、0〜1に広げる）
INNER_BEND_FULL = 0.5  # [rad] 前方の曲がりが、これ以上なら、内側の評価を満額にする（それより緩い曲がりは、割合で小さくする）
INNER_LOOKAHEAD = 60.0  # [unit] 内側かどうかを判定するために、前方を見る距離（pure_pursuit の見る範囲と同じ）


def edge_closeness(lateral_ratio: float) -> float:
    """境界への近さ。0（十分に離れている）〜1（境界の上）。``lateral_ratio`` は、中心からのずれ ÷ 道幅の半分（符号は問わない）。

    近づくほど急に大きくなる（2乗）。コースアウトした（1を超えた）ときは、別の項目（``off_track_penalty``）が受け持つ。
    """
    x = (abs(lateral_ratio) - EDGE_START) / (1.0 - EDGE_START)
    return min(1.0, max(0.0, x)) ** 2


def inner_closeness(lateral: float, half_width: float, bend: float) -> float:
    """カーブの内側の境界への近さ。0〜1。``bend`` は、前方の符号つきの曲がり（左が正。``Track.signed_bend_ahead``）。

    ずれ ``lateral``（左が正）と曲がりの向きが同じ側にいるときだけ（=内側にいるとき）、値を持つ。外側・直線では0。
    急なカーブほど、満額に近づく（``INNER_BEND_FULL`` 以上で満額）。内側を走ること自体は減点せず、境界に寄りすぎたときだけ減点する。
    """
    if half_width <= 0 or lateral * bend <= 0:
        return 0.0
    return edge_closeness(lateral / half_width) * min(1.0, abs(bend) / INNER_BEND_FULL)


@dataclass(frozen=True)
class RewardConfig:
    progress: float = 1.0  # w_p: 前進（最大速度で進んだ場合に1ステップ=1.0）
    speed: float = 0.1  # w_v: 前進速度（最大速度で1.0）
    lateral: float = 0.5  # w_e: 中心線からの偏差（コース端で1.0）
    heading: float = 0.2  # w_h: 進行方向の誤差（180度で1.0）
    smoothness: float = 0.1  # w_a: 操作の変化量
    off_track_penalty: float = -100.0
    finish_bonus: float = 100.0
    # コースアウトから再開するときの、1秒あたりの減点（#88）。再開は、停止時間がタイムに足されるため、時間のロスで損をする。
    # 既定は、再開1回（2秒）で -20（従来の「off_track_penalty の20%」と同じ値）
    respawn_time_loss: float = 10.0
    # 時間の減点（#93）。操作1回（基準の時間）あたりの減点。選択式の前進は、1回20ユニットまでで、最高速度の約39%の進みにしかならない。
    # 0.1なら、最高速度の約10%以上で進めばプラスになる（0.3だと、ほとんどの前進がマイナスで、いちばん遅い前進に逃げた）。
    # 動かないでいる・その場で回り続けることが、損になる。古い結果（この項目が無い設定）は、0として読む
    time_cost: float = 0.1
    # 前に進まない旋回の減点（#108）。1ステップで向きを変えた量（90度で1.0）に、進まなかった割合（前進が無いほど1.0）を掛ける。
    # 前進しながら曲がるのは、ほとんど減点しない。その場の旋回（前進0）は、向きを変えた分だけ減点する。0なら、この項目は無い。
    # 古い結果（この項目が無い設定）は、0として読む
    idle_turn: float = 0.3
    # 境界への接近の減点（#179）。コースアウトの減点（off_track_penalty）とは、別の項目。境界に近づく手前から、近さに応じて減点する。
    # 古い結果（この項目が無い設定）は、0として読む
    edge_proximity: float = 0.3  # 両側の境界への近さ（1ステップ、最大この値）
    inner_proximity: float = 0.5  # カーブの内側の境界への近さ（巻き込み。1ステップ、最大この値）

    def to_dict(self) -> dict:
        return asdict(self)


def step_reward(
    cfg: RewardConfig,
    *,
    progress: float,
    speed: float,
    lateral: float,
    heading: float,
    action_delta: float,
    off_track: bool,
    finished: bool,
    time: float = 0.0,
    turn: float = 0.0,
    edge: float = 0.0,
    inner: float = 0.0,
) -> float:
    """1ステップの報酬。引数は全て正規化済みの値（time は、基準の時間を1とした、進んだ時間。turn は、向きを変えた量で、90度を1とする）。"""
    if off_track:
        return cfg.off_track_penalty
    r = (
        cfg.progress * progress
        + cfg.speed * speed
        - cfg.lateral * lateral**2
        - cfg.heading * heading**2
        - cfg.smoothness * action_delta**2
        - cfg.time_cost * time
        - cfg.idle_turn * turn * min(1.0, max(0.0, 1.0 - progress))  # 進んだ分だけ、旋回の減点は小さい
        - cfg.edge_proximity * edge  # 境界への近さ（0〜1。edge_closeness）
        - cfg.inner_proximity * inner  # カーブの内側の境界への近さ（0〜1。inner_closeness）
    )
    if finished:
        r += cfg.finish_bonus
    return r
