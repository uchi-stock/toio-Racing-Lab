import { describe, expect, it, vi } from 'vitest'
import { ASPECT, makeEdges, makeView, paintCar, paintCourse, paintTrail, toPx } from './course'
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

// 描画の呼び出しを記録するだけの、偽のキャンバス（jsdomには、描く機能が無い）
function fakeCtx() {
  const calls: Record<string, number> = {}
  const writes: Record<string, unknown[]> = {}
  const target: Record<string, unknown> = {}
  const methods = ['fillRect', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'stroke', 'fill', 'setLineDash', 'save', 'restore', 'translate', 'rotate', 'roundRect']
  for (const m of methods) target[m] = vi.fn(() => { calls[m] = (calls[m] ?? 0) + 1 })
  const ctx = new Proxy(target, {
    set(t, k: string, v) {
      writes[k] ??= []
      writes[k].push(v)
      t[k] = v
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, writes }
}

describe('paintCourse', () => {
  it('背景・路面・縁・中心線・スタート線を描く', () => {
    const view = makeView(course)
    const { ctx, calls, writes } = fakeCtx()
    paintCourse(ctx, course, makeEdges(course), view, 400, 283)
    expect(calls.fillRect).toBe(1) // 背景
    expect(calls.stroke).toBeGreaterThanOrEqual(5) // 路面1 + 縁（色・白の破線）×左右 + 中心線
    expect(calls.fill).toBe(12) // スタート線: 6マス×2段
    expect(writes.lineWidth?.[0]).toBeCloseTo(course.width * (400 / view.size), 5) // 路面は、道幅の太さ
    expect(writes.lineWidth?.[1]).toBeCloseTo(Math.max(4, (400 / view.size) * 2.6), 5) // 紅白ラインは従来の倍（#539）
    expect(writes.fillStyle).toContain('#ffffff') // スタート線のチェッカー
  })
})

describe('paintCar', () => {
  it('マシンの向きに回し、白い四角と、進行方向の三角の印を描く', () => {
    const view = makeView(course)
    const { ctx, calls, writes } = fakeCtx()
    paintCar(ctx, view, 400, 283, 50, 15, Math.PI / 2, 0.5)
    expect(calls.save).toBe(1)
    expect(calls.restore).toBe(1)
    expect(calls.rotate).toBe(1)
    expect(calls.roundRect).toBe(1)
    expect(calls.fill).toBe(2) // 四角と三角
    expect(writes.fillStyle?.[0]).toBe('#ffffff') // 既定は白
  })

  it('色と透明度を変えられる（比べる相手の、薄い表示のため）', () => {
    const view = makeView(course)
    const { ctx, writes } = fakeCtx()
    paintCar(ctx, view, 400, 283, 50, 15, 0, 0.5, '#2f7fd6', 0.4)
    expect(writes.fillStyle?.[0]).toBe('#2f7fd6')
    expect(writes.globalAlpha).toEqual([0.4])
  })

  it('画面が小さくても、マシンは、見える大きさ（10px以上）で描く', () => {
    const view = makeView(course)
    const { ctx, calls } = fakeCtx()
    paintCar(ctx, view, 40, 28, 50, 15, 0, 0.001)
    const args = (ctx.roundRect as unknown as { mock: { calls: number[][] } }).mock.calls[0]
    expect(args[2]).toBeGreaterThanOrEqual(10)
    expect(calls.roundRect).toBe(1)
  })
})

describe('paintTrail', () => {
  const frames = [[0, 0, 0], [10, 0, 0], [20, 5, 0], [30, 5, 0]]
  it('指定のコマまでの軌跡を、1本の線でなぞる', () => {
    const view = makeView(course)
    const { ctx, calls } = fakeCtx()
    paintTrail(ctx, view, 400, 283, frames, 2)
    expect(calls.moveTo).toBe(1)
    expect(calls.lineTo).toBe(2) // 3点 → 線分2本
    expect(calls.stroke).toBe(1)
  })

  it('最初のコマだけのときは、線分を引かない', () => {
    const view = makeView(course)
    const { ctx, calls } = fakeCtx()
    paintTrail(ctx, view, 400, 283, frames, 0)
    expect(calls.moveTo).toBe(1)
    expect(calls.lineTo ?? 0).toBe(0)
  })
})
