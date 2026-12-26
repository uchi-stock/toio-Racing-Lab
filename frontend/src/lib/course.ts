import type { Course, Pt } from './types'

export const ASPECT = 297 / 210 // 画面の枠は、印刷するA4横と同じ比率
const BG = '#ffffff'
const ROAD = '#bfc1c1'
const CURB = '#d92b2b'

export interface Edges {
  L: Pt[]
  R: Pt[]
}
export interface View {
  minX: number
  minY: number
  size: number
}

/** 中心線から、左右の縁を作る。 */
export function makeEdges(c: Course): Edges {
  const p = c.centerline
  const n = p.length
  const h = c.width / 2
  const L: Pt[] = []
  const R: Pt[] = []
  for (let i = 0; i < n; i++) {
    const a = p[(i - 1 + n) % n]
    const b = p[(i + 1) % n]
    let tx = b[0] - a[0]
    let ty = b[1] - a[1]
    const m = Math.hypot(tx, ty) || 1
    tx /= m
    ty /= m
    L.push([p[i][0] - ty * h, p[i][1] + tx * h])
    R.push([p[i][0] + ty * h, p[i][1] - tx * h])
  }
  return { L, R }
}

/** コースを、A4横の枠の中央に、余白少なく大きく置く範囲。 */
export function makeView(c: Course): View {
  const xs = c.centerline.map((p) => p[0])
  const ys = c.centerline.map((p) => p[1])
  const pad = Math.max(c.width, 12) * 0.6
  const x0 = Math.min(...xs) - pad
  const x1 = Math.max(...xs) + pad
  const y0 = Math.min(...ys) - pad
  const y1 = Math.max(...ys) + pad
  const size = Math.max(x1 - x0, (y1 - y0) * ASPECT)
  return { minX: (x0 + x1) / 2 - size / 2, minY: (y0 + y1) / 2 - size / ASPECT / 2, size }
}

/** コースの座標 → 画面（canvas）の座標。縦は、上向きが正のコース座標を反転する。 */
export function toPx(view: View, width: number, height: number, x: number, y: number): Pt {
  const s = width / view.size
  return [(x - view.minX) * s, height - (y - view.minY) * s]
}

/** サーキットのカラー: 白い背景・グレーの路面・赤白の縁石・白い破線の中央線・チェッカーのスタート線。 */
export function paintCourse(ctx: CanvasRenderingContext2D, c: Course, e: Edges, view: View, width: number, height: number) {
  const s = width / view.size
  const px = (p: Pt) => toPx(view, width, height, p[0], p[1])
  const trace = (pts: Pt[]) => {
    pts.forEach((p, i) => {
      const [x, y] = px(p)
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    })
    ctx.closePath()
  }
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, width, height)
  // 路面は、中心線を、道幅の太さでなぞる（コースの向きに関わらず、正しく塗れる）
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = ROAD
  ctx.lineWidth = c.width * s
  ctx.beginPath()
  trace(c.centerline)
  ctx.stroke()
  const dash = Math.max(4, s * 3.2)
  // 紅白ライン（縁石）は、従来（1.3ユニット・下限2px）の倍の太さにする（#539）
  ctx.lineWidth = Math.max(4, s * 2.6)
  ctx.strokeStyle = CURB
  for (const side of [e.L, e.R]) {
    ctx.beginPath()
    trace(side)
    ctx.stroke()
  }
  ctx.strokeStyle = '#ffffff'
  ctx.setLineDash([dash, dash])
  for (const side of [e.L, e.R]) {
    ctx.beginPath()
    trace(side)
    ctx.stroke()
  }
  ctx.lineWidth = Math.max(1.5, s * 0.5)
  ctx.setLineDash([dash * 1.4, dash * 1.8])
  ctx.beginPath()
  trace(c.centerline)
  ctx.stroke()
  ctx.setLineDash([])
  // チェッカーのスタート線
  const [ax, ay] = px(e.L[0])
  const [bx, by] = px(e.R[0])
  const cells = 6
  const nx = (bx - ax) / cells
  const ny = (by - ay) / cells
  const tx = -ny
  const ty = nx
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < cells; i++) {
      ctx.fillStyle = (i + j) % 2 ? '#ffffff' : '#1b1d22'
      const x0 = ax + nx * i + tx * j
      const y0 = ay + ny * i + ty * j
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x0 + nx, y0 + ny)
      ctx.lineTo(x0 + nx + tx, y0 + ny + ty)
      ctx.lineTo(x0 + tx, y0 + ty)
      ctx.closePath()
      ctx.fill()
    }
  }
}

/** マシン: toioのように、白い四角。進行方向に小さな三角の印。 */
export function paintCar(ctx: CanvasRenderingContext2D, view: View, width: number, height: number, x: number, y: number, theta: number, body: number, color = '#ffffff', alpha = 1) {
  const s = width / view.size
  const a = Math.max(10, s * body)
  const [cx, cy] = toPx(view, width, height, x, y)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(cx, cy)
  ctx.rotate(-theta)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(-a / 2, -a / 2, a, a, a * 0.12)
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = '#2a2f3a'
  ctx.stroke()
  ctx.fillStyle = '#2a2f3a'
  ctx.beginPath()
  ctx.moveTo(a * 0.36, 0)
  ctx.lineTo(a * 0.08, -a * 0.2)
  ctx.lineTo(a * 0.08, a * 0.2)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** 走ってきた軌跡。 */
export function paintTrail(ctx: CanvasRenderingContext2D, view: View, width: number, height: number, frames: readonly (readonly number[])[], upTo: number) {
  const s = width / view.size
  ctx.strokeStyle = '#2f7fd6'
  ctx.lineWidth = Math.max(2, s * 1.5)
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (let i = 0; i <= upTo; i++) {
    const [x, y] = toPx(view, width, height, frames[i][0], frames[i][1])
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  }
  ctx.stroke()
}
