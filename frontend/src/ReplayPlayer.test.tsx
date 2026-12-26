import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReplayPlayer from './ReplayPlayer'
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
