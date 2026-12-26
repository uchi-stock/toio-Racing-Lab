import { describe, expect, it } from 'vitest'
import { COUNT, DEFAULT_VEHICLE, DT, SPIN, SPIN_SHARE, createGame, ghostFrame, pickDefaultGhost, prepareTrack, project, resultLines, startGame, stepGame, steeringSpeedRatio, timeText, type Ghost } from './play'
import type { Course } from './types'

// 横200・縦100の長方形のコース（反時計回り）。道幅20
const course: Course = { id: 'box', label: '箱', width: 20, length: 600, min_radius_ratio: 1, centerline: [[0, 0], [200, 0], [200, 100], [0, 100]] }
const track = prepareTrack(course)
const V = DEFAULT_VEHICLE
const run = (n: number, f: () => void) => { for (let i = 0; i < n; i++) f() }

describe('コース', () => {
  it('全長は、中心線の長さ（閉じている）。最初の線分は、右向き', () => {
    expect(track.total).toBe(600)
    expect(track.segs[0]).toMatchObject({ tx: 1, ty: 0, len: 200, s0: 0 })
  })
  it('点から、中心線までの距離と、線に沿った位置を出す', () => {
    const p = project(track, 50, 7)
    expect(p.d).toBeCloseTo(7)
    expect(p.s).toBeCloseTo(50)
    expect(project(track, 200, 40).s).toBeCloseTo(240)
  })
})

describe('走行', () => {
  it('スタート前は、スタート地点で、コースの向き。スタートすると、カウント→GO!→走行', () => {
    const g = startGame(track)
    expect(g).toMatchObject({ phase: 'count', x: 0, y: 0, th: 0, count: COUNT })
    stepGame(g, track, V, [1, 1])
    expect(g.banner).toBe('3') // 3秒前から。まだ動かない
    expect(g.x).toBe(0)
    run(COUNT / DT, () => stepGame(g, track, V, [1, 1]))
    expect(g.phase).toBe('run')
    expect(g.banner).toBe('GO!')
    run(Math.ceil(0.6 / DT) + 1, () => stepGame(g, track, V, [0, 0]))
    expect(g.banner).toBe('') // GO! は、少しだけ出す
  })

  it('両方のモーターを上に押すと、直進する（最高速度×時間）。片方だけだと、曲がる', () => {
    const g = startGame(track)
    g.phase = 'run'
    stepGame(g, track, V, [1, 1])
    expect(g.x).toBeCloseTo(V.maxSpeed * DT)
    expect(g.th).toBe(0)
    expect(g.vl).toBe(V.maxSpeed)
    const h = startGame(track)
    h.phase = 'run'
    stepGame(h, track, V, [0, 1]) // 右だけ → 左へ曲がる
    expect(h.th).toBeGreaterThan(0)
  })

  it('走行制約: 直進が最も速く、急ハンドルほど遅く、最も急で1/5（#563）', () => {
    expect(steeringSpeedRatio(1, 1)).toBe(1)
    expect(steeringSpeedRatio(0.8, 1)).toBeGreaterThan(steeringSpeedRatio(0.4, 1))
    expect(steeringSpeedRatio(0, 1)).toBeCloseTo(0.2)
    expect(steeringSpeedRatio(-1, 1)).toBe(1) // その場の旋回は対象外
    const g = startGame(track)
    g.phase = 'run'
    stepGame(g, track, V, [0, 1]) // 最も急なハンドル
    expect(g.vr).toBeCloseTo(V.maxSpeed * 0.2)
  })

  it('コースアウトすると、その場でスピンし、そのあと道路中央へ移動して再開する（合わせて2秒。タイムに加算）', () => {
    const g = startGame(track)
    g.phase = 'run'
    g.x = 100
    g.y = 11 // 道幅の半分（10）より外
    stepGame(g, track, V, [0, 0])
    expect(g).toMatchObject({ phase: 'spin', respawns: 1, offs: 1, banner: 'コースアウト 1回目' })
    expect(g.y).toBeCloseTo(11) // コースアウトした地点のまま（先に、中央へは戻らない）
    const before = g.elapsed
    // 前半: その場で回る。位置は変わらず、向きだけが変わる
    run(Math.round((SPIN * SPIN_SHARE) / DT / 2), () => stepGame(g, track, V, [1, 1]))
    expect(g.phase).toBe('spin')
    expect([g.x, g.y]).toEqual([100, 11])
    expect(Math.abs(g.th)).toBeGreaterThan(0.5)
    // 後半: 道路中央へ、少しずつ近づく
    run(Math.round((SPIN * SPIN_SHARE) / DT / 2) + 3, () => stepGame(g, track, V, [1, 1]))
    expect(g.phase).toBe('spin')
    expect(g.y).toBeLessThan(11)
    expect(g.y).toBeGreaterThan(0)
    // 終わると、中央・コースの向きで、再開する
    run(SPIN / DT, () => { if (g.phase === 'spin') stepGame(g, track, V, [1, 1]) })
    expect(g.phase).toBe('run')
    expect(g.y).toBeCloseTo(0)
    expect(g.th).toBeCloseTo(0)
    expect(g.elapsed - before).toBeCloseTo(SPIN) // 停止時間の分が、タイムに入る
    // 回数の上限は無い（#134）。以前の上限（3回）を超えても、終わらず、スピンして再開する
    for (let i = 2; i <= 6; i++) {
      g.y = 11
      stepGame(g, track, V, [0, 0])
      expect(g).toMatchObject({ phase: 'spin', respawns: i, banner: `コースアウト ${i}回目` })
      run(SPIN / DT, () => stepGame(g, track, V, [0, 0]))
      expect(g.phase).toBe('run')
    }
  })

  it('1周すると、ゴール', () => {
    const g = startGame(track)
    g.phase = 'run'
    g.progress = track.total - 1
    g.s = 599
    g.x = 0
    g.y = 0
    stepGame(g, track, V, [1, 1])
    expect(g).toMatchObject({ phase: 'done', ok: true, banner: 'ゴール!' })
  })
})

describe('結果の文面', () => {
  const done = (t: number, offs = 0) => ({ ...createGame(track), phase: 'done' as const, ok: true, elapsed: t, offs })
  const ghost: Ghost = { name: 'AI', dt: 0.1, frames: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], lapTime: 10, completed: true }

  it('自己ベストを更新したら、新しい値を返す。前より遅ければ、前のベストを出す', () => {
    const a = resultLines(done(12.3, 1), null, null)
    expect(a.best).toBeCloseTo(12.3, 5)
    expect(a.lines[0]).toEqual(['あなた: ', { b: '12.30 秒' }, '（コースアウト 1回・スピン分を含む）'])
    expect(a.lines[1]).toEqual(['🎉 このコースの自己ベストです'])
    const b = resultLines(done(15), null, 12.3)
    expect(b.best).toBeNull()
    expect(b.lines[1]).toEqual(['自己ベスト: 12.30 秒'])
  })
  it('AIに、勝ったとき・負けたとき', () => {
    expect(resultLines(done(9), ghost, null).lines.slice(2)).toEqual([['AI（AI）: 10.00 秒'], [{ b: 'AIに勝ちました！' }, '（1.00 秒差）']])
    expect(resultLines(done(11.5), ghost, null).lines[3]).toEqual(['AIに 1.50 秒 負けました'])
  })
  it('完走できなかったら、挑戦をうながす', () => {
    const g = { ...done(5), ok: false }
    expect(resultLines(g, ghost, null)).toEqual({ lines: [['コースアウトが多すぎて、終了しました。もう一度、挑戦してください。']], best: null })
  })
})

describe('ゴースト・時間の表示', () => {
  const ghost: Ghost = { name: 'AI', dt: 0.1, frames: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], lapTime: 3.5, completed: true }
  it('スタート前・カウント中は、スタート地点。走り始めたら、経過時間のコマ。終わりを超えたら、最後のコマ', () => {
    const g = createGame(track)
    g.elapsed = 5
    expect(ghostFrame(g, ghost)).toEqual([0, 0, 0])
    g.phase = 'run'
    g.elapsed = 0.1
    expect(ghostFrame(g, ghost)).toEqual([1, 0, 0])
    g.elapsed = 99
    expect(ghostFrame(g, ghost)).toEqual([2, 0, 0])
  })
  it('AIのタイムを、並べて出す', () => {
    const g = createGame(track)
    g.elapsed = 1.234
    expect(timeText(g, null)).toBe('1.23 秒')
    expect(timeText(g, ghost)).toBe('1.23 秒（AI 3.50 秒）')
  })
})

describe('勝負するAIの既定', () => {
  const r = (id: string, kind: string, total: number | null, extra: object = {}) => ({ id, kind, summary: { total_time: total }, ...extra })
  it('人間並みの反応があれば、それ。無ければ、連続値で合計が最短のPPO（選択式は除く）', () => {
    expect(pickDefaultGhost([r('pp', 'pure-pursuit', 9), r('a', 'ppo', 12), r('h', 'ppo', 30, { reaction: 'human' })]).id).toBe('h')
    expect(pickDefaultGhost([r('pp', 'pure-pursuit', 9), r('a', 'ppo', 12), r('b', 'ppo', 10), r('d', 'ppo', 5, { action_mode: 'discrete' })]).id).toBe('b')
    expect(pickDefaultGhost([r('pp', 'pure-pursuit', 9)]).id).toBe('pp')
    // 未計測（#339）は、選ばない。計測したAIが無ければ、メインの基準
    expect(pickDefaultGhost([r('h', 'ppo', 0, { reaction: 'human', unmeasured: true }), r('old', 'pure-pursuit', 9, { archived: true }), r('pp', 'pure-pursuit', 9)]).id).toBe('pp')
  })
})
