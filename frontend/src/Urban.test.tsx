import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Urban from './Urban'
import type { UrbanData } from './lib/urban'
import { CROSS } from './lib/crossroad.fixture'

const DATA: UrbanData = {
  version: 'u1', seed: 0,
  road: { length: 290, width: 36, stop_line: 160, goal: 270, start_x: 20, speed_ratio: 0.3, body: 23, signal: { green: 4, yellow: 1, red: 4, offset: 5 } },
  summary: { time: 5.68, free_time: 3.3, wait: 0.64, delay: 2.38, violations: 0, off_road: 0, completed: true },
  run: { dt: 0.04, frames: [[20, 0, 0], [60, 0, 0], [130, 0, 0], [130, 0, 0], [271, 0, 0]], signal: 'RRRGG' },
}
const text = (c: HTMLElement, sel: string) => c.querySelector(sel)?.textContent ?? ''

beforeEach(() => { history.replaceState(null, '', '/urban.html') })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('公道モードの画面', () => {
  it('読み込み中は案内を出し、読めたら、結果の表と、信号・状況を出す', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('urban_x1') ? CROSS : DATA) })))
    const { container } = render(<Urban />)
    expect(container.querySelector('#urban-loading')).not.toBeNull()
    await waitFor(() => expect(container.querySelector('#urban-summary')).not.toBeNull())
    expect(text(container, '#urban-time')).toBe('5.7 秒')
    expect(text(container, '#urban-free')).toBe('3.3 秒')
    expect(text(container, '#urban-delay')).toBe('+2.4 秒')
    expect(text(container, '#urban-wait')).toBe('0.6 秒')
    expect(text(container, '#urban-violations')).toBe('0 回')
    expect(text(container, '#urban-verdict')).toBe('完走（違反なし）')
    expect(text(container, '#urban-light')).toBe('信号: 赤')
    expect(text(container, '#urban-status')).toContain('赤信号')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('results/urban_u1.json?build='))
  })

  it('違反があれば、「違反があります」と出す。公道のタブが、選ばれている', async () => {
    const bad = { ...DATA, summary: { ...DATA.summary, violations: 1, completed: false } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('urban_x1') ? CROSS : bad) })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(text(container, '#urban-verdict')).toBe('違反があります'))
    expect(text(container, '#urban-violations')).toBe('1 回')
    expect(text(container, 'nav.tabs a.on')).toBe('公道')
  })

  it('再生位置を動かすと、そのフレームの信号と状況に変わる。一時停止になる', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (String(url).includes('urban_x1') ? CROSS : DATA) })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(container.querySelector('#urban-seek')).not.toBeNull())
    fireEvent.change(container.querySelector('#urban-seek') as HTMLInputElement, { target: { value: '3' } })
    expect(text(container, '#urban-light')).toBe('信号: 青')
    expect(text(container, '#urban-status')).toBe('青信号。進んでいます')
    expect(text(container, '#urban-play')).toBe('▶ 再生')
    fireEvent.change(container.querySelector('#urban-seek') as HTMLInputElement, { target: { value: '4' } })
    expect(text(container, '#urban-status')).toBe('目的地に着きました')
    expect(text(container, '#urban-play')).toBe('↻ もう一度')
  })

  it('読み込めなければ、案内を出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })))
    const { container } = render(<Urban />)
    await waitFor(() => expect(container.querySelector('#urban-error')).not.toBeNull())
    expect(text(container, '#urban-error')).toContain('読み込めませんでした')
  })
})
