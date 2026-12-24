"""道路ネットワーク（節と辺）と、最短距離のルート探索（#172 第2弾）。

節（交差点・道の端）と、辺（道の区間）で、道を管理する。ルートは、Dijkstra法で、最短距離のものを選ぶ。
小さい道なので、自前の実装（標準ライブラリだけ）でよい。
"""

from __future__ import annotations

import heapq
import math
from dataclasses import dataclass, field


@dataclass
class RoadNetwork:
    """節の座標と、双方向の辺。辺の長さは、節の間の直線距離。"""

    nodes: dict[str, tuple[float, float]] = field(default_factory=dict)
    edges: dict[str, dict[str, float]] = field(default_factory=dict)

    def add_node(self, name: str, x: float, y: float) -> None:
        self.nodes[name] = (float(x), float(y))
        self.edges.setdefault(name, {})

    def add_road(self, a: str, b: str) -> None:
        """節 ``a`` と ``b`` を結ぶ、双方向の道を足す。"""
        (ax, ay), (bx, by) = self.nodes[a], self.nodes[b]
        d = math.hypot(bx - ax, by - ay)
        self.edges[a][b] = d
        self.edges[b][a] = d

    def shortest_route(self, start: str, goal: str) -> tuple[list[str], float]:
        """``start`` から ``goal`` への、最短距離のルート（節の並び）と、その距離。たどり着けなければ ``ValueError``。"""
        if start not in self.nodes or goal not in self.nodes:
            raise ValueError("知らない節です")
        dist = {start: 0.0}
        prev: dict[str, str] = {}
        heap = [(0.0, start)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == goal:
                break
            if d > dist.get(u, math.inf):
                continue
            for v, w in self.edges[u].items():
                nd = d + w
                if nd < dist.get(v, math.inf):
                    dist[v], prev[v] = nd, u
                    heapq.heappush(heap, (nd, v))
        if goal not in dist:
            raise ValueError(f"{start} から {goal} へは、行けません")
        route = [goal]
        while route[-1] != start:
            route.append(prev[route[-1]])
        return route[::-1], dist[goal]
