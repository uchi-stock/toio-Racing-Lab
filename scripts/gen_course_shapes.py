"""学習画面の、コースのカード用の絵（上から見た中心線）を作る（#170・#338）。

選択肢ごとに、実際のコース生成（固定のシード）の中心線を、約40点に間引き、100×70の枠に収まるよう、
縦横の比を保ったまま、拡大・縮小する。出力: frontend/src/lib/course-shapes.ts
「ふつう」は、混ぜる3つの条件 × 4つのシードの12コースから、形に幅のある4つを、最遠点サンプリングで選ぶ。
使い方: python scripts/gen_course_shapes.py   （選択肢の条件を変えたら、実行し直す）
"""

from pathlib import Path

import numpy as np

from toio_racer.simulator.generator import NORMAL_MIX, CourseConditions, generate_track
from toio_racer.simulator.track import Track, wrap_angle

OUT = Path(__file__).resolve().parents[1] / "frontend" / "src" / "lib" / "course-shapes.ts"
SEED = 7  # 「難しい」「最難」で、同じシード。形の違いは、条件の違いだけで出る
W, H, PAD = 100.0, 70.0, 6.0
POINTS = 40
NORMAL_NAMES = ("easy", "standard", "a4-tight")  # NORMAL_MIX の順
NORMAL_SEEDS = (0, 1, 2, 7)  # 「ふつう」の候補のシード
NORMAL_PICKS = 4
TIGHT_RATIO = 1.5  # 急カーブ: 曲がりの半径が、道幅のこの倍より小さいところ


def features(track: Track) -> list[float]:
    """形の特徴: 縦横比（長い辺 / 短い辺）・最小半径比（最小の曲がりの半径 / 道幅）・全長・急カーブの割合。"""
    size = track.points.max(axis=0) - track.points.min(axis=0)
    step = np.roll(track.points, -1, axis=0) - track.points
    heading = np.arctan2(step[:, 1], step[:, 0])
    curvature = np.abs(wrap_angle(np.roll(heading, -1) - heading)) / track.spacing
    tight = float((curvature * track.width > 1.0 / TIGHT_RATIO).mean())
    return [float(size.max() / size.min()), track.min_radius() / track.width, track.length, tight]


def pick_diverse(rows: list[list[float]], count: int) -> list[int]:
    """特徴を標準化し、最遠点サンプリングで ``count`` 個を選ぶ（番号の小さい順で返す）。

    平均にいちばん近いものから始め、選んだものから最も遠いものを、1つずつ足す。乱数は使わないので、いつも同じ結果になる。
    """
    x = np.asarray(rows, dtype=float)
    z = (x - x.mean(axis=0)) / x.std(axis=0)
    picked = [int(np.linalg.norm(z, axis=1).argmin())]
    while len(picked) < count:
        nearest = np.min([np.linalg.norm(z - z[i], axis=1) for i in picked], axis=0)
        picked.append(int(nearest.argmax()))
    return sorted(picked)


def normal_examples() -> list[tuple[str, int, Track]]:
    """「ふつう」のカードに並べる、4つの例（条件の名前・シード・コース）。"""
    candidates = [
        (name, seed, generate_track(seed, conditions=cond))
        for name, cond in zip(NORMAL_NAMES, NORMAL_MIX, strict=True) for seed in NORMAL_SEEDS
    ]
    return [candidates[i] for i in pick_diverse([features(t) for _, _, t in candidates], NORMAL_PICKS)]


def shape(track: Track) -> list[list[float]]:
    pts = np.asarray(track.points, dtype=float)
    idx = np.linspace(0, len(pts), POINTS, endpoint=False).astype(int)
    pts = pts[idx]
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    scale = min((W - 2 * PAD) / max(hi[0] - lo[0], 1e-6), (H - 2 * PAD) / max(hi[1] - lo[1], 1e-6))
    out = (pts - (lo + hi) / 2) * scale + np.array([W / 2, H / 2])
    out[:, 1] = H - out[:, 1]  # 画面は、下向きが正（コースの上下を、そのまま見せる）
    return [[round(float(x), 1), round(float(y), 1)] for x, y in out]


def render() -> str:
    """course-shapes.ts の中身。"""
    choices = {
        "normal": [t for _, _, t in normal_examples()],
        "hard": [generate_track(SEED, conditions=CourseConditions.preset("hard"))],
        "expert": [generate_track(SEED, conditions=CourseConditions.preset("expert"))],
    }
    lines = [
        "// 自動生成: scripts/gen_course_shapes.py（学習画面の、コースのカード用の絵。#170・#338）。手で編集しない",
        "// 中心線を、100×70の枠に収めた点（閉じた道）。選択肢ごとの条件で、実際にコース生成した形。「ふつう」は、幅のある4つの例",
        "export const COURSE_SHAPES: Record<string, [number, number][][]> = {",
    ]
    for cid, tracks in choices.items():
        lines.append(f"  '{cid}': [")
        lines += ["    [" + ",".join(f"[{x},{y}]" for x, y in shape(t)) + "]," for t in tracks]
        lines.append("  ],")
    lines.append("}")
    return "\n".join(lines) + "\n"


def main() -> None:
    OUT.write_text(render(), encoding="utf-8")
    print(f"{OUT.name} を作りました（ふつうの例: {', '.join(f'{n} {s}' for n, s, _ in normal_examples())}）")


if __name__ == "__main__":
    main()
