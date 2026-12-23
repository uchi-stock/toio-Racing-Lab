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
MM_PER_UNIT = 1.38  # 1ユニットあたりのmm（導出値。公式は、座標とmmの換算を定めていない: docs/toio-specs.md）
_FLIP = MAT_Y[0] + MAT_Y[1]  # y の反転の軸（= 2 × 250）

# toio コア キューブの実寸（公式の技術仕様。出典は docs/toio-specs.md）
CUBE_BODY_MM = 31.8  # 本体（底面）の一辺
CUBE_TREAD_MM = 26.6  # 車輪の間隔（左右の中心）
CUBE_AXLE_OFFSET_MM = 3.8  # 車輪の軸の位置（本体の中心から前寄り）
CUBE_MAX_SPEED_MM_S = 350.0  # 最高速度（直進）
CUBE_MAX_TURN_DEG_S = 1500.0  # 最高速度（回転）

# A4（横）。コースは、これを基準にする。印刷できる範囲は、余白10mmを除いた大きさ
A4_MM = (297.0, 210.0)
A4_MARGIN_MM = 10.0
A4_PRINT_MM = (A4_MM[0] - 2 * A4_MARGIN_MM, A4_MM[1] - 2 * A4_MARGIN_MM)


A4_PAD_MM = 5.0  # コースの周りの余白（A4に印刷するとき）
A4_FIT_MARGIN_UNITS = 2.0  # 余裕（ユニット）


# A3（横）。公式プレイマットと同じ用紙（#256）。コースの大きさの基準は、v6から、こちらにする
A3_MM = MAT_PAGE_MM
A3_MARGIN_MM = A4_MARGIN_MM
A3_PRINT_MM = (A3_MM[0] - 2 * A3_MARGIN_MM, A3_MM[1] - 2 * A3_MARGIN_MM)
A3_BLEED_MM = 3.0  # 印刷サービス（グラフィック社のtoio用プレイマット）の入稿テンプレートの塗り足し。ページは、仕上がり（420×297）の外側に3mmずつ広い（426×303）
A3_SCALE = A3_PRINT_MM[0] / A4_PRINT_MM[0]  # A4の印刷範囲に対する、A3の印刷範囲の長さの比（約1.44）。道幅・形を、この倍率で大きくする


def a4_fit_area() -> tuple[float, float, float]:
    """A4（横）1枚に、実寸で印刷できる、路面の範囲 ``(幅, 高さ, 縁からの余白)``（ユニット）。"""
    margin = A4_PAD_MM / MM_PER_UNIT + A4_FIT_MARGIN_UNITS
    return A4_PRINT_MM[0] / MM_PER_UNIT, A4_PRINT_MM[1] / MM_PER_UNIT, margin


def a3_fit_area() -> tuple[float, float, float]:
    """A3（横）1枚（公式プレイマットと同じ用紙）に、実寸で収まる、路面の範囲 ``(幅, 高さ, 縁からの余白)``（ユニット）。"""
    margin = A4_PAD_MM / MM_PER_UNIT + A4_FIT_MARGIN_UNITS
    return A3_PRINT_MM[0] / MM_PER_UNIT, A3_PRINT_MM[1] / MM_PER_UNIT, margin


def page_fit_area(page: str) -> tuple[float, float, float]:
    """用紙（``a4`` か ``a3``）に収まる、路面の範囲 ``(幅, 高さ, 縁からの余白)``（ユニット）。"""
    if page == "a4":
        return a4_fit_area()
    if page == "a3":
        return a3_fit_area()
    raise ValueError("pageは a4 か a3 を指定してください")


def page_scale(page: str) -> float:
    """A4を基準にした、用紙ごとのコースの倍率（道幅・形に、かける）。a4=1、a3=約1.44。"""
    return 1.0 if page == "a4" else A3_SCALE if page == "a3" else page_fit_area(page)[0]


def mm_to_units(mm: float) -> float:
    """ミリメートル → 座標のユニット。"""
    return mm / MM_PER_UNIT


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
