import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReplayPlayer, { LOOP_PAUSE_MS } from './ReplayPlayer'
import type { Course, Lap } from './lib/types'

const course: Course = {
  id: 'oval', label: 'オーバル', width: 20, length: 300, min_radius_ratio: 1.2,
  centerline: [[0, 0], [100, 0], [100, 40], [0, 40]],
}
// dt=1秒/フレームにして、テスト中に再生位置がほとんど進まないようにする
const lap: Lap = { completed: true, lap_time: 20, frames: Array.from({ length: 21 }, (_, i) => [i * 5, 0, 0] as [number, number, number]) }

const show = () => render(<ReplayPlayer course={course} lap={lap} dt={1} body={18} />)
const playButton = () => document.querySelector('#play') as HTMLButtonElement
const seek = () => document.querySelector('#seek') as HTMLInputElement
const time = () => document.querySelector('#time')?.textContent

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // jsdomには、描画が無い
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('シークと再生切替のスマホ操作（#494）', () => {
  it('キャンバスタップで再生／一時停止を切り替え、中央にアイコンを一瞬出す', async () => {
    const user = userEvent.setup()
    show()
    expect(playButton().textContent).toContain('一時停止') // 読み込み後、自動で再生する
    const canvas = document.querySelector('#cv') as HTMLElement
    await user.click(canvas)
    expect(playButton().textContent).toContain('▶ 再生')
    expect(document.querySelector('.stage-flash')?.textContent).toBe('⏸')
    await user.click(canvas)
    expect(playButton().textContent).toContain('一時停止')
    expect(document.querySelector('.stage-flash')?.textContent).toBe('▶')
    await waitFor(() => expect(document.querySelector('.stage-flash')).toBeNull(), { timeout: 2000 }) // 一瞬で消える
  })

  it('再生中にスクラブしたら、指を離したときに再生へ戻る', () => {
    show()
    expect(playButton().textContent).toContain('一時停止')
    fireEvent.pointerDown(seek())
    fireEvent.change(seek(), { target: { value: '10' } })
    expect(time()).toBe('10.0 / 20.0 秒')
    expect(playButton().textContent).toContain('▶ 再生') // スクラブ中は止まっている
    fireEvent.pointerUp(seek())
    expect(playButton().textContent).toContain('一時停止') // 離したら、元の再生状態へ戻る
  })

  it('一時停止中にスクラブしても、指を離したときに勝手に再生しない', async () => {
    const user = userEvent.setup()
    show()
    await user.click(playButton())
    expect(playButton().textContent).toContain('▶ 再生')
    fireEvent.pointerDown(seek())
    fireEvent.change(seek(), { target: { value: '5' } })
    fireEvent.pointerUp(seek())
    expect(time()).toBe('5.0 / 20.0 秒')
    expect(playButton().textContent).toContain('▶ 再生')
  })

  it('再生中に終わりまでスクラブしたら、止めたままにする。キャンバスタップで頭から再生する', async () => {
    const user = userEvent.setup()
    show()
    fireEvent.pointerDown(seek())
    fireEvent.change(seek(), { target: { value: '20' } })
    fireEvent.pointerUp(seek())
    expect(playButton().textContent).toContain('もう一度')
    await user.click(document.querySelector('#cv') as HTMLElement)
    expect(playButton().textContent).toContain('一時停止')
    expect(time()).toContain('0.0 / 20.0 秒')
    expect(screen.queryByText(/もう一度/)).toBeNull()
  })
})

describe('ループ再生（#679）', () => {
  // requestAnimationFrame を、手で進める時計に置き換える（performance.now も合わせる）
  let now = 0
  let queue: Array<(t: number) => void> = []
  beforeEach(() => {
    now = 0
    queue = []
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { queue.push(cb); return queue.length })
    vi.stubGlobal('cancelAnimationFrame', () => { queue = [] })
  })
  afterEach(() => { vi.unstubAllGlobals() })
  const tick = (ms: number) => {
    now += ms
    const cbs = queue
    queue = []
    act(() => { cbs.forEach((cb) => cb(now)) })
  }
  // 1秒/フレーム・21コマ（最後は20コマ目 = 20秒）。最後まで送る
  const runToEnd = () => { for (let i = 0; i < 25 && time() !== '20.0 / 20.0 秒'; i += 1) tick(1000) }
  const showLoop = (loop: boolean) => render(<ReplayPlayer course={course} lap={lap} dt={1} body={18} loop={loop} />)

  it('loop有り: 最後で、約1秒止まり（位置・時間・「一時停止」のまま）、スタートへ戻って、繰り返す', () => {
    showLoop(true)
    runToEnd()
    expect(time()).toBe('20.0 / 20.0 秒')
    tick(LOOP_PAUSE_MS - 100)
    expect(time(), '止めている間は、ゴールの位置のまま').toBe('20.0 / 20.0 秒')
    expect(playButton().textContent, '止めている間も、再生中の扱い').toContain('一時停止')
    tick(200)
    expect(time(), '約1秒たったら、スタートへ戻る').toBe('0.0 / 20.0 秒')
    tick(3000)
    expect(time(), '戻ったあとも、再生が続く').not.toBe('0.0 / 20.0 秒')
    runToEnd()
    expect(time(), '何周でも').toBe('20.0 / 20.0 秒')
    tick(LOOP_PAUSE_MS + 50)
    expect(time()).toBe('0.0 / 20.0 秒')
  })

  it('loop無し（既定。シミュレーター）: 最後で止まり、「もう一度」が出る。頭へは戻らない', () => {
    showLoop(false)
    runToEnd()
    expect(time()).toBe('20.0 / 20.0 秒')
    tick(5000)
    expect(time()).toBe('20.0 / 20.0 秒')
    expect(playButton().textContent).toContain('もう一度')
  })

  it('一時停止中は、頭へ戻らない。止めている間に一時停止しても、戻らない', () => {
    showLoop(true)
    tick(3000)
    fireEvent.click(playButton()) // 一時停止
    const paused = time()
    tick(5000)
    expect(time(), '一時停止中は動かない').toBe(paused)
    fireEvent.click(playButton()) // 再開
    runToEnd()
    fireEvent.click(playButton()) // ゴールで止めている間に、一時停止
    tick(LOOP_PAUSE_MS * 3)
    expect(time(), 'ゴールで一時停止したら、戻らない').toBe('20.0 / 20.0 秒')
    expect(playButton().textContent).toContain('もう一度')
  })

  it('シークバーで最後まで送ったときは、止まったまま（ループしない）', () => {
    showLoop(true)
    tick(1000)
    fireEvent.pointerDown(seek())
    fireEvent.change(seek(), { target: { value: '20' } })
    fireEvent.pointerUp(seek())
    tick(LOOP_PAUSE_MS * 3)
    expect(time()).toBe('20.0 / 20.0 秒')
    expect(playButton().textContent).toContain('もう一度')
  })
})
