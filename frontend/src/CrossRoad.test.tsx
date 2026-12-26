import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Urban from './Urban'
import { CROSS } from './lib/crossroad.fixture'
import { crossLight, crossStatus, paintCross } from './lib/crossroad'

const text = (c: HTMLElement, sel: string) => c.querySelector(sel)?.textContent ?? ''
beforeEach(() => { history.replaceState(null, '', '/urban.html') })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('十字路の画面', () => {
  it('初期状態は一時停止で、画面外で再生が終わらない。目的地を切り替えても、自動再生しない（#489）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => CROSS })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(container.querySelector('#cross-summary')).not.toBeNull())
    expect(text(container, '#cross-play')).toBe('▶ 再生') // 一時停止が初期状態
    expect(container.querySelector('#cross-play')?.classList.contains('play-primary')).toBe(true) // 目立つ再生ボタン
    expect(text(container, '#cross-clock')).toContain('0.0 /')
    fireEvent.click(container.querySelector('[data-goal="S"]') as HTMLElement)
    expect(text(container, '#cross-play')).toBe('▶ 再生') // 切り替えても、自動再生しない
    expect(text(container, '#cross-clock')).toContain('0.0 /')
    fireEvent.click(container.querySelector('#cross-play') as HTMLElement)
    expect(text(container, '#cross-play')).toBe('⏸ 一時停止') // 押せば、再生が始まる
  })

  it('目的地を切り替えると、ルートと結果が変わる。東西と南北の信号が、逆になる', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => CROSS })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(container.querySelector('#cross-summary')).not.toBeNull())
    expect(text(container, '#cross-route')).toBe('W → C → E（300）')
    expect(text(container, '#cross-light-ew')).toBe('東西の信号: 赤')
    expect(text(container, '#cross-light-ns')).toBe('南北の信号: 青')
    expect(text(container, '#cross-verdict')).toBe('完走（違反なし）')
    fireEvent.click(container.querySelector('[data-goal="S"]') as HTMLElement)
    expect(text(container, '#cross-route')).toBe('W → C → S（300）')
    expect(text(container, '#cross-violations')).toBe('1 回')
    expect(text(container, '#cross-verdict')).toBe('違反があります')
    expect(container.querySelector('[data-goal="S"]')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('再生位置で、状況が変わる。一時停止・もう一度', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => CROSS })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(container.querySelector('#cross-seek')).not.toBeNull())
    const seek = container.querySelector('#cross-seek') as HTMLInputElement
    fireEvent.change(seek, { target: { value: '2' } })
    expect(text(container, '#cross-status')).toBe('赤信号。停止線の手前で待っています')
    expect(text(container, '#cross-play')).toBe('▶ 再生')
    fireEvent.change(seek, { target: { value: '3' } })
    expect(text(container, '#cross-status')).toBe('交差点を通過しました。目的地へ進んでいます')
    fireEvent.change(seek, { target: { value: '4' } })
    expect(text(container, '#cross-status')).toBe('目的地に着きました')
    expect(text(container, '#cross-play')).toBe('↻ もう一度')
    fireEvent.click(container.querySelector('#cross-play') as HTMLElement)
    expect(text(container, '#cross-clock')).toContain('0.0 /')
  })

  it('読み込めなければ、案内を出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: !String(url).includes('urban_x1'), status: 404, json: async () => ({}) })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(container.querySelector('#cross-error')).not.toBeNull())
  })
})

describe('十字路の状況の文章・描画', () => {
  const run = CROSS.runs.E
  it('青のとき、減速のとき、色が範囲外のとき', () => {
    expect(crossStatus(CROSS, { ...run, signal: 'GGGGG' }, 1)).toBe('東西が青信号。進んでいます')
    expect(crossStatus(CROSS, { ...run, signal: 'YYYYY', frames: [[-130, 0, 0], [-120, 0, 0], [-119, 0, 0]] }, 1)).toBe('黄信号。停止線の手前で減速しています')
    expect(crossLight(run, 99, 'ew')).toBe('G')
  })
  it('描画は、例外を出さない', () => {
    const calls: string[] = []
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : () => calls.push(String(k))), set: () => true }) as unknown as CanvasRenderingContext2D
    paintCross(ctx, CROSS, run, 0, 200)
    expect(calls).toContain('fillRect')
  })
})
