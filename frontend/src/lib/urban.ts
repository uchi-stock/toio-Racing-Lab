// 公道モード（#172）の再生データ（app/results/urban_u1.json。Pythonが書き出す）の形と、描画・状況の文章。
// 道は、まっすぐな1本。座標は、道に沿った座標（始点が x=0・中心線が y=0）。

export type Light = 'G' | 'Y' | 'R'

export interface UrbanData {
  version: string
  seed: number
  road: {
    length: number; width: number; stop_line: number; goal: number; start_x: number; speed_ratio: number; body: number
    signal: { green: number; yellow: number; red: number; offset: number }
  }
  summary: { time: number | null; free_time: number | null; wait: number; delay: number | null; violations: number; off_road: number; completed: boolean }
  run: { dt: number; frames: [number, number, number][]; signal: string }
}

export const URBAN_URL = 'results/urban_u1.json'
export const LIGHT_COLORS: Record<Light, string> = { G: '#2ecc71', Y: '#f1c40f', R: '#e74c3c' }
export const LIGHT_LABELS: Record<Light, string> = { G: '青', Y: '黄', R: '赤' }
const DIM = '#3a3f4b'
const IDLE_SPEED = 1 // これより遅ければ、止まっているとみなす [unit/秒]

/** 描画の余白。キャンバスの縦横比は、(道の長さ + 余白) : 高さ */
export const MARGIN_X = 10
export const VIEW_HEIGHT = 90

export const lightAt = (data: UrbanData, fi: number): Light => (data.run.signal[fi] as Light | undefined) ?? 'G'

const speedAt = (data: UrbanData, fi: number): number => {
  const f = data.run.frames
  return fi > 0 ? Math.hypot(f[fi][0] - f[fi - 1][0], f[fi][1] - f[fi - 1][1]) / data.run.dt : 0
}

/** この時点の、車と信号の状況（画面に文章で出す） */
export function statusAt(data: UrbanData, fi: number): string {
  const f = data.run.frames
  const { road } = data
  if (fi >= f.length - 1 && f[fi][0] >= road.goal) return '目的地に着きました'
  const front = f[fi][0] + road.body / 2
  if (front > road.stop_line) return '信号を通過しました。目的地へ進んでいます'
  const light = lightAt(data, fi)
  if (light === 'G') return '青信号。進んでいます'
  return speedAt(data, fi) < IDLE_SPEED ? `${LIGHT_LABELS[light]}信号。停止線の手前で待っています` : `${LIGHT_LABELS[light]}信号。停止線の手前で減速しています`
}

/** 道・停止線・ゴール・信号機・車を描く（フレーム ``fi`` の様子） */
export function paintUrban(ctx: CanvasRenderingContext2D, data: UrbanData, fi: number, w: number, h: number): void {
  const { road } = data
  const k = w / (road.length + MARGIN_X * 2)
  ctx.setTransform(k, 0, 0, k, MARGIN_X * k, (h / 2))
  ctx.clearRect(-MARGIN_X, -VIEW_HEIGHT / 2, road.length + MARGIN_X * 2, VIEW_HEIGHT)
  const half = road.width / 2
  ctx.fillStyle = '#b9c0b4' // 路面の外（白い停止線が、道の外の白と、つながって見えないように）
  ctx.fillRect(-MARGIN_X, -VIEW_HEIGHT / 2, road.length + MARGIN_X * 2, VIEW_HEIGHT)
  ctx.fillStyle = '#4b4f58'
  ctx.fillRect(0, -half, road.length, road.width)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.2
  ctx.setLineDash([8, 8])
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(road.length, 0)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = '#ffffff' // 停止線
  ctx.fillRect(road.stop_line, -half, 3, road.width)
  for (let i = 0; i < 4; i++) { // ゴール（市松）
    ctx.fillStyle = i % 2 ? '#ffffff' : '#222222'
    ctx.fillRect(road.goal, -half + (i * road.width) / 4, 5, road.width / 4)
  }
  const light = lightAt(data, fi)
  ctx.fillStyle = '#222831' // 信号機（道の脇）
  ctx.fillRect(road.stop_line - 10, -half - 22, 46, 18)
  ;(['R', 'Y', 'G'] as Light[]).forEach((l, i) => {
    ctx.fillStyle = l === light ? LIGHT_COLORS[l] : DIM
    ctx.beginPath()
    ctx.arc(road.stop_line + 2 + i * 14, -half - 13, 5, 0, Math.PI * 2)
    ctx.fill()
  })
  const [x, y, th] = data.run.frames[fi]
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(th)
  ctx.fillStyle = '#3498db'
  ctx.fillRect(-road.body / 2, -road.body / 2, road.body, road.body)
  ctx.fillStyle = '#ffffff' // 前を向いた印
  ctx.fillRect(road.body / 2 - 4, -3, 4, 6)
  ctx.restore()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}
