"""Pygameによる2D描画。学習時には使わない（デバッグ・リプレイ用）。

ヘッドレス環境では ``SDL_VIDEODRIVER=dummy`` を設定して ``rgb_array`` を取得できる。
"""

from __future__ import annotations

import numpy as np

from ..mat import CUBE_BODY_MM, mm_to_units

WINDOW = 640
MARGIN = 30
BG = (30, 33, 40)
ROAD = (70, 75, 85)
EDGE = (230, 230, 235)
CENTER = (120, 125, 135)
TRAIL = (80, 200, 255)
CAR = (255, 255, 255)
CAR_MARK = (42, 47, 58)


class Renderer:
    def __init__(self, human: bool = False):
        import os

        if not human:
            os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
        import pygame

        self.pg = pygame
        pygame.init()
        self.human = human
        self.surface = (
            pygame.display.set_mode((WINDOW, WINDOW)) if human else pygame.Surface((WINDOW, WINDOW))
        )
        self.font = pygame.font.Font(None, 24)
        self.clock = pygame.time.Clock()

    def _fit(self, track):
        lo, hi = track.points.min(axis=0), track.points.max(axis=0)
        pad = track.width
        lo, hi = lo - pad, hi + pad
        scale = (WINDOW - 2 * MARGIN) / float((hi - lo).max())
        return lambda p: (np.asarray(p) - lo) * scale + MARGIN, scale

    def draw(self, env):
        pg, track, veh = self.pg, env.track, env.vehicle
        to_px, scale = self._fit(track)
        self.surface.fill(BG)
        pts = track.points
        tang = np.stack([np.cos(track._seg_heading), np.sin(track._seg_heading)], axis=1)
        normal = np.stack([-tang[:, 1], tang[:, 0]], axis=1)
        left = pts[: len(tang)] + normal * track.half_width
        right = pts[: len(tang)] - normal * track.half_width
        ring = [to_px(p) for p in left] + [to_px(p) for p in right[::-1]]
        if track.closed:
            pg.draw.polygon(self.surface, ROAD, [to_px(p) for p in left])
            pg.draw.polygon(self.surface, BG, [to_px(p) for p in right])
            pg.draw.lines(self.surface, EDGE, True, [to_px(p) for p in left], 2)
            pg.draw.lines(self.surface, EDGE, True, [to_px(p) for p in right], 2)
        else:
            pg.draw.polygon(self.surface, ROAD, ring)
            pg.draw.lines(self.surface, EDGE, False, [to_px(p) for p in left], 2)
            pg.draw.lines(self.surface, EDGE, False, [to_px(p) for p in right], 2)
        pg.draw.lines(self.surface, CENTER, track.closed, [to_px(p) for p in pts], 1)
        if len(env._trail) > 1:
            pg.draw.lines(self.surface, TRAIL, False, [to_px(p) for p in env._trail], 2)
        # マシン: toioのように白い四角。進行方向に小さな三角の印を付ける
        c, s = np.cos(veh.theta), np.sin(veh.theta)
        half = max(mm_to_units(CUBE_BODY_MM) / 2.0 * scale, 5.0)  # toio本体の実寸（31.8mm角）の半分

        def tf(x, y):
            # 画面のy軸は下向きなので、ワールドのy成分は反転する
            return to_px(veh.pos) + half * np.array([c * x - s * y, -(s * x + c * y)])

        body = [tf(1, 1), tf(1, -1), tf(-1, -1), tf(-1, 1)]
        pg.draw.polygon(self.surface, CAR, body)
        pg.draw.polygon(self.surface, CAR_MARK, [tf(0.72, 0), tf(0.16, 0.4), tf(0.16, -0.4)])
        hud = (
            f"t={env._elapsed:5.1f}s  v={veh.speed:5.1f}  "
            f"dev={env._lateral:+5.1f}  reward={env._last_reward:+6.2f}"
        )
        self.surface.blit(self.font.render(hud, True, EDGE), (10, 6))
        if self.human:
            pg.display.flip()
            pg.event.pump()
            self.clock.tick(env.metadata["render_fps"])
        return np.transpose(pg.surfarray.array3d(self.surface), (1, 0, 2))

    def close(self):
        self.pg.quit()
