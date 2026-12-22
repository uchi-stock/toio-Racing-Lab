import { describe, expect, it } from 'vitest'
import { ASPECT, makeEdges, makeView, toPx } from './course'
import type { Course } from './types'

// 幅10・横100の、まっすぐな辺を持つ長方形のコース
const course: Course = {
  id: 'rect', label: '長方形', width: 10, length: 260, min_radius_ratio: 1,
  centerline: [[0, 0], [100, 0], [100, 30], [0, 30]],
}

describe('makeEdges', () => {
  it('中心線の左右に、道幅の半分だけ離れた縁を作る', () => {
    const { L, R } = makeEdges(course)
    expect(L).toHaveLength(4)
    // 下辺の中ほどの点（右向きに進む）は、左が上（+y）、右が下（-y）
    const i = 1
    expect(Math.abs(L[i][1] - course.centerline[i][1])).toBeGreaterThan(0)
    for (let k = 0; k < 4; k++) {
      const d = Math.hypot(L[k][0] - R[k][0], L[k][1] - R[k][1])
      expect(d).toBeCloseTo(course.width, 5)
    }
  })
})

describe('makeView', () => {
  it('コース全体が、A4横の比率の枠に収まり、中央に置かれる', () => {
    const v = makeView(course)
    const h = v.size / ASPECT
    for (const [x, y] of course.centerline) {
      expect(x).toBeGreaterThan(v.minX)
      expect(x).toBeLessThan(v.minX + v.size)
      expect(y).toBeGreaterThan(v.minY)
      expect(y).toBeLessThan(v.minY + h)
    }
    const cx = v.minX + v.size / 2
    const cy = v.minY + h / 2
    expect(cx).toBeCloseTo(50, 5)
    expect(cy).toBeCloseTo(15, 5)
  })
})

describe('toPx', () => {
  it('上向きが正のコース座標を、画面の下向きの座標へ反転する', () => {
    const view = { minX: 0, minY: 0, size: 100 }
    expect(toPx(view, 200, 100, 0, 0)).toEqual([0, 100]) // 左下 → 画面の左下
    expect(toPx(view, 200, 100, 100, 50)).toEqual([200, 0]) // 右・高さ50 → 画面の右上
  })
})
