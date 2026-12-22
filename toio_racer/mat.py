"""公式プレイマット（A3横）の座標と、変換。

出典: 入稿テンプレート「toio用プレイマット」の説明ページ。
- 用紙は A3横（420×297mm）
- 座標の範囲は、左上の角が (x=98, y=142)、右下の角が (x=402, y=358)。x は右向き、y は下向き
- 縮尺は、420mm ÷ 304 ≒ 1.38mm/ユニット（導出値。外形の角が座標範囲の端に一致している前提。実機で測って確かめる: #40）

シミュレーターの座標（``sim``）は、y が上向き。マットの中心 (250, 250) を通る水平線で、y を反転した形にする。
このため、コースが載る矩形は、シミュレーターでも toio座標でも、同じ x 98〜402、y 142〜358 になる。
角度は、シミュレーターが「反時計回りが正」、toio座標（y が下向き）が「画面上で時計回りが正」で、符号が逆になる
（toioの角度の向きは、実機で確かめる: #40）。
"""

from __future__ import annotations

import math

MAT_X = (98.0, 402.0)  # toio座標の範囲
MAT_Y = (142.0, 358.0)
MAT_MARGIN = 8.0  # マットの縁から、コース（路面を含む）までの余白 [ユニット]（外形の3mm内側＋toio本体のはみ出し）
MAT_CENTER = (250.0, 250.0)
MAT_PAGE_MM = (420.0, 297.0)  # A3横
MM_PER_UNIT = 1.38  # 1ユニットあたりのmm（導出値）
_FLIP = MAT_Y[0] + MAT_Y[1]  # y の反転の軸（= 2 × 250）


def sim_to_toio(x: float, y: float) -> tuple[float, float]:
    """シミュレーターの座標 → toio座標。"""
    return x, _FLIP - y


def toio_to_sim(x: float, y: float) -> tuple[float, float]:
    """toio座標 → シミュレーターの座標。（反転は、自分自身の逆変換）"""
    return x, _FLIP - y


def sim_to_toio_pose(x: float, y: float, theta: float) -> tuple[float, float, float]:
    """シミュレーターの位置と角度（ラジアン）→ toioの位置と角度（度、0〜360）。"""
    tx, ty = sim_to_toio(x, y)
    return tx, ty, math.degrees(-theta) % 360.0


def toio_to_sim_pose(x: float, y: float, degrees: float) -> tuple[float, float, float]:
    """toioの位置と角度（度）→ シミュレーターの位置と角度（ラジアン、-π〜π）。"""
    sx, sy = toio_to_sim(x, y)
    th = -math.radians(degrees)
    return sx, sy, math.atan2(math.sin(th), math.cos(th))


def to_page_mm(x: float, y: float) -> tuple[float, float]:
    """シミュレーターの座標 → A3横のページ上の位置 [mm]（左上が原点、下向きが正）。"""
    tx, ty = sim_to_toio(x, y)
    return (tx - MAT_X[0]) * MM_PER_UNIT, (ty - MAT_Y[0]) * MM_PER_UNIT


def in_mat(x: float, y: float, margin: float = 0.0) -> bool:
    """シミュレーターの座標が、マットの範囲（縁から ``margin`` 内側）にあるか。"""
    tx, ty = sim_to_toio(x, y)
    return MAT_X[0] + margin <= tx <= MAT_X[1] - margin and MAT_Y[0] + margin <= ty <= MAT_Y[1] - margin
