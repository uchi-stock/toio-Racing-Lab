// 手動運転の、ゲームの計算（画面に依存しない）。以前の app/play.html と同じ動き（#51）。
// 車両モデルは、シミュレーター（toio_racer/simulator/vehicle.py）と同じ差動二輪。
import type { Course, Pt } from './types'

export const DT = 0.05 // 1ステップの秒数
export const SPIN = 2.0 // コースアウトしたときの停止時間（秒。タイムに加算）。前半は、その場でスピン。後半は、道路中央へ移動
export const SPIN_SHARE = 0.75 // 停止時間のうち、その場でスピンする割合（シミュレーターの SPIN_SHARE と同じ。#107）
// コースアウトの再開の回数に、上限は無い（#134）。終わるのは、ゴールしたときだけ
export const COUNT = 3 // スタートまでのカウント（秒）
export const STEERING_MIN_SPEED_RATIO = 0.2 // 走行制約（#563）: 最も急なハンドルでの速度の割合（1/5）。シミュレーターと同じ

/** 走行制約（#563）の速度の割合。直進で1、最も急なハンドル（片輪が止まる）で STEERING_MIN_SPEED_RATIO。
 * その場の旋回（前進速度が0）は対象外。コースアウト時のスピンは stepSpin で、ここを通らない。 */
export function steeringSpeedRatio(vl: number, vr: number): number {
  const denom = Math.abs(vl) + Math.abs(vr)
  if (denom <= 1e-9 || Math.abs(vl + vr) <= 1e-9) return 1
  const steer = Math.abs(vr - vl) / denom // 0（直進）〜1（最も急なハンドル）
  return 1 - (1 - STEERING_MIN_SPEED_RATIO) * steer
}
const GO_FLASH = 0.6 // 「GO!」を出しておく秒数

export interface Vehicle {
  wheelBase: number
  maxSpeed: number
  body: number
}
// toio コア キューブの実寸: 車輪の間隔26.6mm、最高速度350mm/秒、本体31.8mm（1ユニット=1.38mm）
export const DEFAULT_VEHICLE: Vehicle = { wheelBase: 19.275, maxSpeed: 253.623, body: 23.043 }

interface Seg {
  a: Pt
  tx: number
  ty: number
  len: number
  s0: number
}
export interface Track {
  segs: Seg[]
  total: number
  width: number
}

/** 中心線を、線分に分ける（閉じたコース）。 */
export function prepareTrack(c: Course): Track {
  const p = c.centerline
  const n = p.length
  const segs: Seg[] = []
  let total = 0
  for (let i = 0; i < n; i++) {
    const a = p[i]
    const b = p[(i + 1) % n]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    segs.push({ a, tx: (b[0] - a[0]) / len, ty: (b[1] - a[1]) / len, len, s0: total })
    total += len
  }
  return { segs, total, width: c.width }
}

export interface Projection {
  d: number // 中心線までの距離
  s: number // 中心線に沿った位置
  qx: number
  qy: number
  tx: number
  ty: number
}

/** 点から、中心線でいちばん近い点。 */
export function project(t: Track, x: number, y: number): Projection {
  let best: Projection | null = null
  for (const sg of t.segs) {
    const dx = x - sg.a[0]
    const dy = y - sg.a[1]
    const u = Math.max(0, Math.min(sg.len, dx * sg.tx + dy * sg.ty))
    const qx = sg.a[0] + sg.tx * u
    const qy = sg.a[1] + sg.ty * u
    const d = Math.hypot(x - qx, y - qy)
    if (!best || d < best.d) best = { d, s: sg.s0 + u, qx, qy, tx: sg.tx, ty: sg.ty }
  }
  return best as Projection
}

/** 角度を、-π〜π に直す（向きは、近いほうへ回す）。 */
export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

export type Phase = 'ready' | 'count' | 'run' | 'spin' | 'done'

export interface Game {
  phase: Phase
  x: number
  y: number
  th: number
  vl: number
  vr: number
  s: number
  progress: number
  elapsed: number
  count: number
  spin: number
  respawns: number
  offs: number
  trail: Pt[]
  spinFrom: { x: number; y: number; th: number } | null // コースアウトした地点（その場でスピンする）
  spinTo: { x: number; y: number; th: number } | null // 再開する地点（道路中央・コースの向き）
  ok: boolean | null // 終わったとき: ゴールしたか
  banner: string // 画面に出す短い文字（カウント・GO!・コースアウト n/3・ゴール!）
  goLeft: number // 「GO!」を出す、残りの秒数
}

/** スタート前の状態（スタート地点に置き、コースの向きに合わせる）。 */
export function createGame(t: Track): Game {
  const sg = t.segs[0]
  return {
    phase: 'ready', x: sg.a[0], y: sg.a[1], th: Math.atan2(sg.ty, sg.tx), vl: 0, vr: 0, s: 0, progress: 0,
    elapsed: 0, count: COUNT, spin: 0, respawns: 0, offs: 0, trail: [[sg.a[0], sg.a[1]]], spinFrom: null, spinTo: null, ok: null, banner: '', goLeft: 0,
  }
}

export function startGame(t: Track): Game {
  const g = createGame(t)
  g.phase = 'count'
  return g
}

function finish(g: Game, ok: boolean) {
  g.phase = 'done'
  g.ok = ok
  g.banner = ok ? 'ゴール!' : '終了'
}

/** 1ステップ（DT秒）進める。input は、左右のモーター（-1〜1）。 */
export function stepGame(g: Game, t: Track, v: Vehicle, input: readonly [number, number]) {
  if (g.phase === 'count') stepCount(g)
  else if (g.phase === 'spin') stepSpin(g)
  else if (g.phase === 'run') stepRun(g, t, v, input)
}

/** カウントダウン。0になったら、走行へ。 */
function stepCount(g: Game) {
  g.count -= DT
  g.banner = g.count > 0 ? String(Math.ceil(g.count)) : 'GO!'
  if (g.count <= 0) {
    g.phase = 'run'
    g.goLeft = GO_FLASH
  }
}

/** コースアウトのスピン。その場で1回転し、そのあと、道路中央へ移動して、コースの向きに合わせる。終わったら、走行へ。 */
function stepSpin(g: Game) {
  g.spin += DT
  g.elapsed += DT
  const from = g.spinFrom as NonNullable<Game['spinFrom']>
  const to = g.spinTo as NonNullable<Game['spinTo']>
  const spinTime = SPIN * SPIN_SHARE
  if (g.spin < spinTime) {
    // 前半: コースアウトした地点で、その場で1回転する
    g.th = from.th + (2 * Math.PI * g.spin) / spinTime
  } else {
    // 後半: 道路中央へ移動しながら、コースの向きに合わせる
    const u = Math.min(1, (g.spin - spinTime) / (SPIN - spinTime))
    g.x = from.x + (to.x - from.x) * u
    g.y = from.y + (to.y - from.y) * u
    g.th = from.th + wrapAngle(to.th - from.th) * u
  }
  if (g.spin >= SPIN) {
    g.x = to.x
    g.y = to.y
    g.th = to.th
    g.vl = g.vr = 0
    g.phase = 'run'
    g.banner = ''
  }
}

/** 走行。進めて、進んだ距離を数え、コースアウトならスピンへ、ゴールなら終了へ。 */
function stepRun(g: Game, t: Track, v: Vehicle, input: readonly [number, number]) {
  if (g.goLeft > 0) {
    g.goLeft -= DT
    if (g.goLeft <= 0) g.banner = ''
  }
  // 走行制約（#563）: 直進が最も速く、急ハンドルほど遅くなる。両輪を同じ割合で落とす
  const ratio = steeringSpeedRatio(input[0], input[1])
  g.vl = input[0] * v.maxSpeed * ratio
  g.vr = input[1] * v.maxSpeed * ratio
  const speed = (g.vl + g.vr) / 2
  const w = (g.vr - g.vl) / v.wheelBase
  const mid = g.th + (w * DT) / 2
  g.x += speed * Math.cos(mid) * DT
  g.y += speed * Math.sin(mid) * DT
  g.th += w * DT
  g.elapsed += DT
  g.trail.push([g.x, g.y])
  const pr = project(t, g.x, g.y)
  let ds = pr.s - g.s
  if (ds > t.total / 2) ds -= t.total
  if (ds < -t.total / 2) ds += t.total
  g.s = pr.s
  g.progress += ds
  if (pr.d > t.width / 2) {
    g.offs++
    g.respawns++
    g.phase = 'spin'
    g.spin = 0
    g.vl = g.vr = 0
    // その場（コースアウトした地点）でスピンし、そのあと、最寄りの中心線の上へ移動する（#107）
    g.spinFrom = { x: g.x, y: g.y, th: g.th }
    g.spinTo = { x: pr.qx, y: pr.qy, th: Math.atan2(pr.ty, pr.tx) }
    g.banner = `コースアウト ${g.respawns}回目`
    return
  }
  if (g.progress >= t.total) finish(g, true)
}

/** 時間の表示。AIのタイムがあれば、並べて出す。 */
export function timeText(g: Game, ghost: Ghost | null): string {
  return `${g.elapsed.toFixed(2)} 秒` + (ghost && ghost.completed ? `（AI ${ghost.lapTime.toFixed(2)} 秒）` : '')
}

export interface Ghost {
  name: string
  dt: number
  frames: [number, number, number][]
  lapTime: number
  completed: boolean
}

/** ゴーストの、いまの位置（スタート前・カウント中は、スタート地点）。 */
export function ghostFrame(g: Game, ghost: Ghost): [number, number, number] {
  const t = g.phase === 'ready' || g.phase === 'count' ? 0 : g.elapsed
  const i = Math.min(ghost.frames.length - 1, Math.floor(Math.max(0, t) / ghost.dt))
  return ghost.frames[i]
}

export type Line = (string | { b: string })[]

/** 終わったときの、結果の文面。自己ベストを更新するなら、best に新しい値を返す。 */
export function resultLines(g: Game, ghost: Ghost | null, prevBest: number | null): { lines: Line[]; best: number | null } {
  if (!g.ok) return { lines: [['コースアウトが多すぎて、終了しました。もう一度、挑戦してください。']], best: null }
  const t = g.elapsed
  const lines: Line[] = [['あなた: ', { b: `${t.toFixed(2)} 秒` }, `（コースアウト ${g.offs}回・スピン分を含む）`]]
  let best: number | null = null
  if (!(prevBest != null && prevBest <= t)) {
    best = t
    lines.push(['🎉 このコースの自己ベストです'])
  } else lines.push([`自己ベスト: ${prevBest.toFixed(2)} 秒`])
  if (ghost && ghost.completed) {
    const d = t - ghost.lapTime
    lines.push([`AI（${ghost.name}）: ${ghost.lapTime.toFixed(2)} 秒`])
    lines.push(d < 0 ? [{ b: 'AIに勝ちました！' }, `（${(-d).toFixed(2)} 秒差）`] : [`AIに ${d.toFixed(2)} 秒 負けました`])
  }
  return { lines, best }
}

/** 勝負するAIの既定。人間並みの反応のものを、いちばんに（人間と勝負しやすい）。無ければ、連続値で合計が最短のPPO。 */
export function pickDefaultGhost<R extends { id: string; kind: string; reaction?: string; action_mode?: string; unmeasured?: boolean; archived?: boolean; summary: { total_time: number | null } }>(all: R[]): R {
  const runs = all.filter((r) => !r.unmeasured) // 未計測の結果（#339）は、走りが無く、勝負できない
  const human = runs.find((r) => r.reaction === 'human')
  const ppo = runs
    .filter((r) => r.kind === 'ppo' && r.summary.total_time != null && r.reaction !== 'human' && r.action_mode !== 'discrete')
    .sort((x, y) => (x.summary.total_time as number) - (y.summary.total_time as number))[0]
  return human ?? ppo ?? runs.find((r) => !r.archived) ?? runs[0] ?? all[0]
}
