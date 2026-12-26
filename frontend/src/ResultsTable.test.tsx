import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Results, { tableColumnWidths } from './Results'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({
  id, label, width: 20, length: 300, min_radius_ratio: 1.2,
  centerline: [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][],
})
const run = (id: string, name: string, lap: Record<string, number | null>): Run => {
  const done = Object.values(lap).filter((t) => t != null) as number[]
  return {
    id, name, kind: 'ppo', created: '2026-12-22T00:00:00+00:00',
    summary: { completed: done.length, courses: 2, total_time: done.reduce((a, b) => a + b, 0), lap_times: lap },
  }
}

beforeEach(() => {
  history.replaceState(null, '', '/results.html?v=v5')
  const runs = [
    run('pp', 'Pure Pursuit', { oval: 3.6, fuji: 3.65 }),
    run('long', 'ppo-lookahead-speed-residual-200k', { oval: 5.0, fuji: 5.5 }),
  ]
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('index_')
      ? { runs }
      : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('走行履歴の表の列幅（#483）', () => {
  it('列幅は固定配分で合計100%になり、合計列まで画面内に収まる。長いモデル名は全名が見える', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    const cols = [...container.querySelectorAll('#table colgroup col')] as HTMLElement[]
    expect(cols.map((c) => c.getAttribute('data-col'))).toEqual(['model', 'oval', 'fuji', 'total', 'created'])
    const widths = cols.map((c) => parseFloat(c.style.width))
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100)
    expect(widths[0]).toBeGreaterThanOrEqual(26) // モデル列に幅を確保し、1文字ずつ折り返さない
    expect(widths[3]).toBeGreaterThan(0) // 合計列
    const link = container.querySelector('[data-run-row="long"] a.name-link') as HTMLElement
    expect(link.textContent).toBe('ppo-lookahead-speed-residual-200k')
    expect(link.getAttribute('title')).toBe('ppo-lookahead-speed-residual-200k')
  })

  it('コース数が多い版でも、配分の合計は100%のまま', () => {
    for (const n of [2, 3, 4, 5]) {
      const w = tableColumnWidths(n)
      expect(w.model + w.course * n + w.total + w.created).toBeCloseTo(100)
      expect(w.model).toBeGreaterThanOrEqual(26)
    }
  })
})
