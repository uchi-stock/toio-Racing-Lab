// 公道モード 第2弾（#172）: 十字路の再生データ（app/results/urban_x1.json。Pythonが書き出す）の形と、描画・状況の文章。
// 座標は、数学の向き（x が東、y が北）。描画のときに、y を反転する。
import { LIGHT_COLORS, LIGHT_LABELS, type Light } from './urban'

export interface CrossRun {
  goal: string; route: string[]; route_length: number
  completed: boolean; arrived: boolean; time: number | null; wait: number; violations: number; off_road: number
  dt: number; frames: [number, number, number][]; signal: string; ns_signal: string; centerline: [number, number][]
}
export interface CrossData {
  version: string; seed: number
  road: { arm: number; width: number; stop_line: number; body: number }
  goals: Record<string, string>
  runs: Record<string, CrossRun>
}

export const CROSS_URL = 'results/urban_x1.json'
const CROSS_MARGIN = 12
const IDLE_SPEED = 1
const DIM = '#3a3f4b'

export const crossLight = (run: CrossRun, fi: number, axis: 'ew' | 'ns'): Light =>
  ((axis === 'ew' ? run.signal : run.ns_signal)[fi] as Light | undefined) ?? 'G'

/** この時点の、車と信号の状況（画面に文章で出す） */
export function crossStatus(data: CrossData, run: CrossRun, fi: number): string {
  const f = run.frames
  if (fi >= f.length - 1 && run.arrived) return '目的地に着きました'
  const front = f[fi][0] + data.road.body / 2
  if (front > data.road.stop_line) return '交差点を通過しました。目的地へ進んでいます'
  const light = crossLight(run, fi, 'ew')
  if (light === 'G') return '東西が青信号。進んでいます'
  const v = fi > 0 ? Math.hypot(f[fi][0] - f[fi - 1][0], f[fi][1] - f[fi - 1][1]) / run.dt : 0
  return v < IDLE_SPEED ? `${LIGHT_LABELS[light]}信号。停止線の手前で待っています` : `${LIGHT_LABELS[light]}信号。停止線の手前で減速しています`
}

/** 十字路・停止線・選ばれたルート・信号機・車を描く */
export function paintCross(ctx: CanvasRenderingContext2D, data: CrossData, run: CrossRun, fi: number, size: number): void {
  const { arm, width, stop_line: stop, body } = data.road
  const span = arm + CROSS_MARGIN
  const k = size / (span * 2)
  ctx.setTransform(k, 0, 0, -k, size / 2, size / 2) // y を反転（北が上）
  ctx.fillStyle = '#b9c0b4'
  ctx.fillRect(-span, -span, span * 2, span * 2)
  ctx.fillStyle = '#4b4f58'
  ctx.fillRect(-arm, -width / 2, arm * 2, width)
  ctx.fillRect(-width / 2, -arm, width, arm * 2)
  ctx.strokeStyle = '#f1c40f' // 選ばれたルート
  ctx.lineWidth = 2
  ctx.setLineDash([6, 5])
  ctx.beginPath()
  run.centerline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = '#ffffff' // 停止線（西からの進入側。右半分＝進行方向の右側は、道の中心から下）
  ctx.fillRect(stop, -width / 2, 3, width / 2)
  const lamp = (x: number, y: number, light: Light) => {
    ctx.fillStyle = '#222831'
    ctx.fillRect(x - 9, y - 9, 18, 18)
    ctx.fillStyle = LIGHT_COLORS[light]
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = DIM; ctx.lineWidth = 0.8; ctx.stroke()
  }
  lamp(stop - 12, width / 2 + 12, crossLight(run, fi, 'ew')) // 東西の信号機
  lamp(width / 2 + 12, -(width / 2 + 12), crossLight(run, fi, 'ns')) // 南北の信号機
  ctx.fillStyle = '#ffffff' // 目的地の印（市松のかわりに、白い四角）
  const [gx, gy] = run.centerline[run.centerline.length - 1]
  ctx.fillRect(gx - 4, gy - 4, 8, 8)
  const [x, y, th] = run.frames[fi]
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(th)
  ctx.fillStyle = '#3498db'
  ctx.fillRect(-body / 2, -body / 2, body, body)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(body / 2 - 4, -3, 4, 6)
  ctx.restore()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}
