"""学習画面の、コースのカード用の絵（上から見た中心線）を作る（#170）。

選択肢ごとに、実際のコース生成（固定のシード）の中心線を、約40点に間引き、100×70の枠に収まるよう、
縦横の比を保ったまま、拡大・縮小する。出力: frontend/src/lib/course-shapes.ts
使い方: python scripts/gen_course_shapes.py   （選択肢の条件を変えたら、実行し直す）
"""

from pathlib import Path

import numpy as np

from toio_racer.simulator.generator import CourseConditions, generate_track

SEED = 7  # 全ての選択肢で、同じシード。形の違いは、条件の違いだけで出る
W, H, PAD = 100.0, 70.0, 6.0
POINTS = 40
CHOICES = {
    "easy": CourseConditions.preset("easy"),
    "standard": CourseConditions.preset("standard"),
    "hard": CourseConditions.preset("hard"),
    "expert": CourseConditions.preset("expert"),
    "a4-tight": CourseConditions.parse(["fit_a4=true", "min_radius_ratio=0.4"], CourseConditions.preset("standard")),
}


def shape(conditions: CourseConditions) -> list[list[float]]:
    pts = np.asarray(generate_track(SEED, conditions=conditions).points, dtype=float)
    idx = np.linspace(0, len(pts), POINTS, endpoint=False).astype(int)
    pts = pts[idx]
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    scale = min((W - 2 * PAD) / max(hi[0] - lo[0], 1e-6), (H - 2 * PAD) / max(hi[1] - lo[1], 1e-6))
    out = (pts - (lo + hi) / 2) * scale + np.array([W / 2, H / 2])
    out[:, 1] = H - out[:, 1]  # 画面は、下向きが正（コースの上下を、そのまま見せる）
    return [[round(float(x), 1), round(float(y), 1)] for x, y in out]


def main() -> None:
    lines = [
        "// 自動生成: scripts/gen_course_shapes.py（学習画面の、コースのカード用の絵。#170）。手で編集しない",
        "// 中心線を、100×70の枠に収めた点（閉じた道）。選択肢ごとの条件で、実際にコース生成（シード7）した形",
        "export const COURSE_SHAPES: Record<string, [number, number][]> = {",
    ]
    for cid, cond in CHOICES.items():
        pts = ",".join(f"[{x},{y}]" for x, y in shape(cond))
        lines.append(f"  '{cid}': [{pts}],")
    lines.append("}")
    Path("frontend/src/lib/course-shapes.ts").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("frontend/src/lib/course-shapes.ts を作りました")


if __name__ == "__main__":
    main()
