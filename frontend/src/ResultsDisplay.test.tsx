import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Results from './Results'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][] })

beforeEach(() => { history.replaceState(null, '', '/results.html?v=v5') })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

// --- 表示は上位10件・日時列と最新順（#341）---
describe('Results（上位10件と日時。#341）', () => {
  // 合計が遅い順に並べた12件。速いものほど新しい（日時順と合計順で、上位が入れ替わる）
  const MANY: Run[] = Array.from({ length: 12 }, (_, i) => ({
    id: `r${i}`, name: `モデル${i}`, kind: 'ppo',
    created: `2026-12-${String(10 + i).padStart(2, '0')}T00:00:00+00:00`,
    summary: { completed: 2, courses: 2, total_time: 30 - i, lap_times: { oval: 15 - i / 2, fuji: 15 - i / 2 } },
  }))
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: MANY } : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
  })
  const rowIds = (c: HTMLElement) => [...c.querySelectorAll('#table tr[data-run-row]')].map((e) => e.getAttribute('data-run-row'))

  it('全量から並べ替えて、上位10件だけを出す。件数と日時列が出る', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10))
    expect(rowIds(container)).toEqual(['r11', 'r10', 'r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2']) // 合計が速い順の上位10件
    expect(container.querySelector('#shown-count')?.textContent).toBe('全12件中、上位10件を表示')
    expect([...container.querySelectorAll('[data-run-row="r11"] .created-line')].map((e) => e.textContent)).toEqual(['12-21', '09:00']) // 日付と時刻で改行（日本時間。#450）
  })

  it('モデル名のセルに順位が出て、「もっと見る」で11件目以降も見られる（#490）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10))
    expect(container.querySelector('[data-run-row="r11"] .rank')?.textContent).toBe('1位')
    expect(container.querySelector('[data-run-row="r2"] .rank')?.textContent).toBe('10位')
    expect(container.querySelector('#show-more')?.textContent).toContain('もっと見る（残り2件）')
    fireEvent.click(container.querySelector('#show-more') as HTMLElement)
    expect(rowIds(container)).toEqual(['r11', 'r10', 'r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1', 'r0'])
    expect(container.querySelector('[data-run-row="r1"] .rank')?.textContent).toBe('11位')
    expect(container.querySelector('[data-run-row="r0"] .rank')?.textContent).toBe('12位')
    expect(container.querySelector('#show-more')).toBeNull() // 全件出たら、ボタンは消える
    expect(container.querySelector('#shown-count')).toBeNull()
  })

  it('追加表示した分も、詳細の前へ・次へで辿れる。並べ替えると表示は10件に戻る（#490）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10))
    fireEvent.click(container.querySelector('#show-more') as HTMLElement)
    fireEvent.click(container.querySelector('[data-run-row="r1"] a.name-link') as HTMLElement) // 11位
    expect(container.querySelector('.sheet h2')?.textContent).toBe('モデル1')
    fireEvent.click(container.querySelector('#run-next') as HTMLElement)
    expect(container.querySelector('.sheet h2')?.textContent).toBe('モデル0') // 12位へ進める
    expect((container.querySelector('#run-next') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(container.querySelector('#run-prev') as HTMLElement)
    expect(container.querySelector('.sheet h2')?.textContent).toBe('モデル1')
    fireEvent.click(container.querySelector('.sheet-close') as HTMLElement)
    await waitFor(() => expect(container.querySelector('.sheet')).toBeNull())
    fireEvent.click(container.querySelector('#table th button[data-sort-col="created"]') as HTMLElement)
    expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10) // 並べ替えで戻る
  })

  it('共有アドレスで11件目以降の詳細を開くと、その分まで表が広がる（#490）', async () => {
    history.replaceState(null, '', '/results.html?v=v5&run=r0') // 12位
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelector('.sheet h2')?.textContent).toBe('モデル0'))
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(12))
    expect((container.querySelector('#run-prev') as HTMLButtonElement).disabled).toBe(false)
  })

  it('日時の見出しを押すと、最新順になる。もう一度押すと古い順。どちらも全量から上位10件', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10))
    fireEvent.click(container.querySelector('#table th button[data-sort-col="created"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['r11', 'r10', 'r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2']) // 最新順
    expect(location.search).toBe('?v=v5&sort=created&dir=desc')
    fireEvent.click(container.querySelector('#table th button[data-sort-col="created"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9']) // 古い順（非表示だった古い分が入る）
    expect(location.search).toBe('?v=v5&sort=created&dir=asc')
  })
})
