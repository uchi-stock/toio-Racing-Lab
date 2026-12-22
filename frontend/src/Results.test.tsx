import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Results from './Results'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][] })
const run = (id: string, name: string, lap: Record<string, number | null>): Run => {
  const done = Object.values(lap).filter((t) => t != null) as number[]
  return { id, name, kind: 'ppo', created: '2026-12-22T00:00:00+00:00', summary: { completed: done.length, courses: 2, total_time: done.length ? done.reduce((a, b) => a + b, 0) : null, lap_times: lap } }
}
const RUNS = [run('pp', 'Pure Pursuit', { oval: 3.6, fuji: 3.65 }), run('ppo', 'PPO A', { oval: 4.2, fuji: null })]

beforeEach(() => {
  history.replaceState(null, '', '/results.html?v=v5')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('index_') ? { runs: RUNS } : { courses: [course('oval', 'オーバルなど'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Results（タイム表）', () => {
  it('行と列を出す。いちばん速いタイムは強調し、未完走は赤、完走数の足りない合計に「n/m完走」を出す', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr').length).toBe(3)) // 見出し＋2モデル
    const rows = [...container.querySelectorAll('#table tr')]
    expect(rows[0].textContent).toContain('富士スピードウェイ')
    const pp = [...rows[1].querySelectorAll('td')]
    expect(pp[0].textContent).toBe('Pure Pursuit')
    expect(pp[1].classList.contains('best')).toBe(true) // オーバル: 3.60 が最速
    expect(pp[2].classList.contains('best')).toBe(true) // 富士: 3.65 は、完走が1つだけで最速
    const ppo = [...rows[2].querySelectorAll('td')]
    expect(ppo[1].classList.contains('best')).toBe(false)
    expect(ppo[2].textContent).toBe('未完走')
    expect(ppo[2].classList.contains('fail')).toBe(true)
    expect(ppo[3].textContent).toContain('1/2完走')
    expect(ppo[3].classList.contains('fail')).toBe(true)
  })

  it('数字を押すと、そのコースとモデルのプレビューへ移る（版・コース・モデルを引き継ぐ）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table a').length).toBe(4))
    const link = container.querySelectorAll('#table a')[1] as HTMLAnchorElement // Pure Pursuit の富士
    expect(link.getAttribute('href')).toBe('./?v=v5&course=fuji&model=pp')
  })

  it('版を切り替えると、アドレスと説明が変わる', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr').length).toBe(3))
    fireEvent.click(container.querySelector('#ver button[data-ver="v2"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v2'))
    expect(container.querySelector('#verinfo')?.textContent).toContain('公式プレイマットに収まる大きさ')
    expect(container.querySelector('#ver button[data-ver="v2"]')?.classList.contains('on')).toBe(true)
  })

  it('読み込めないときは、メッセージを出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response))
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelector('#msg')?.textContent).toContain('読み込めませんでした'))
  })

  it('アーカイブのモデルも、タイム表には残り、印が付く（#126）', async () => {
    RUNS.push({ ...run('old', 'PPO 旧', { oval: 5.0, fuji: null }), archived: true })
    try {
      const { container } = render(<Results />)
      await waitFor(() => expect(container.querySelectorAll('tbody tr, tr').length).toBeGreaterThan(3))
      expect(container.textContent).toContain('PPO 旧')
      expect(container.querySelectorAll('.archived-tag').length).toBe(1)
    } finally {
      RUNS.pop()
    }
  })
})
