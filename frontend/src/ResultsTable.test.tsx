import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Results, { tableColumnWidths } from './Results'
import { isPlayable, parseVersion } from './lib/query'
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

describe('走行履歴の表のリンク（#626）', () => {
  const HEAD_OF: Record<string, string> = { fuji: '富士', oval: 'オーバル', 'suzuka-south': '鈴鹿南' }
  // 表の全てのセルについて、押した先（版×コース）が、プレビューに存在することを確かめる
  function stubAll() {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const isK2 = url.includes('_k2')
      const courses = isK2
        ? [course('suzuka-south', '鈴鹿南コース'), course('fuji', '富士スピードウェイ')]
        : [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')]
      const runs = [
        run('pp', 'Pure Pursuit', isK2 ? { 'suzuka-south': 4.0, fuji: 3.65 } : { oval: 5.35, fuji: 3.65 }),
        run('ppo', 'PPO A', isK2 ? { 'suzuka-south': 5.0, fuji: 5.5 } : { oval: 6.0, fuji: 5.5 }),
      ]
      const body = url.includes('index_') ? { runs } : { courses, vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
  }

  it.each(['v9', 'v8', 'v7'])('%s: 押せるセルは、全て、そのコース・その行のモデルを開く。開く先の版×コースは、プレビューに存在する', async (v) => {
    stubAll()
    history.replaceState(null, '', `/results.html?v=${v}`)
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    const version = parseVersion(v)
    const heads = [...container.querySelectorAll('#table th')].map((e) => e.textContent ?? '')
    let links = 0
    for (const row of container.querySelectorAll('#table tr[data-run-row]')) {
      const cells = [...row.querySelectorAll('td')]
      cells.forEach((cell, i) => {
        const a = cell.querySelector('a.time') as HTMLAnchorElement | null
        if (!a) return
        links += 1
        const q = new URLSearchParams(a.getAttribute('href')?.split('?')[1] ?? '')
        const courseId = q.get('course') as string
        expect(q.get('model')).toBe(row.getAttribute('data-run-row'))
        expect(isPlayable(version, courseId), `${v}|${courseId} は、プレビューに無い`).toBe(true)
        expect(q.get('v')).toBe(version) // 表の版の画面で開く（コース集のコースも、メインで選ぶ。#688）
        expect(heads[i]).toContain(HEAD_OF[courseId]) // 押したセルの列と、開くコースが同じ
      })
    }
    expect(links).toBeGreaterThan(0)
  })

  it('v9の表に、オーバルの列は無い。合計は、表の数字の足し算で、順位も、その合計の順（#632）', async () => {
    stubAll()
    history.replaceState(null, '', '/results.html?v=v9')
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    expect([...container.querySelectorAll('#table col')].map((c) => c.getAttribute('data-col'))).toEqual(['model', 'fuji', 'suzuka-south', 'total', 'created'])
    const rows = [...container.querySelectorAll('#table tr[data-run-row]')]
    expect(rows.map((r) => r.getAttribute('data-run-row'))).toEqual(['pp', 'ppo'])
    expect(rows.map((r) => r.querySelector('td.sum')?.textContent)).toEqual(['7.65', '10.50'])
  })

  it('v8の表は、変わらない（オーバルの列があり、合計は小数1桁）', async () => {
    stubAll()
    history.replaceState(null, '', '/results.html?v=v8')
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    expect([...container.querySelectorAll('#table col')].map((c) => c.getAttribute('data-col'))).toEqual(['model', 'oval', 'fuji', 'total', 'created'])
    expect(container.querySelector('[data-run-row="pp"] td.sum')?.textContent).toBe('9.0')
  })

  it('アーカイブ（v7）の富士は、プレビューで再生できないため、押せない。数字は残し、理由を出す', async () => {
    stubAll()
    history.replaceState(null, '', '/results.html?v=v7')
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    const row = container.querySelector('[data-run-row="pp"]') as HTMLElement
    const span = row.querySelector('span.time') as HTMLElement
    expect(span.textContent).toBe('3.65')
    expect(span.getAttribute('title')).toContain('再生できません')
    expect(row.querySelectorAll('a.time').length).toBeGreaterThan(0) // オーバルは、押せる
  })

  it('v7の富士は、アーカイブの画面に無いため、押せない（#688）', async () => {
    stubAll()
    history.replaceState(null, '', '/results.html?v=v7')
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    const row = container.querySelector('[data-run-row="pp"]') as HTMLElement
    expect(row.querySelector('a.time[href*="course=fuji"]')).toBeNull()
    expect(row.querySelector('span.time')?.getAttribute('title')).toContain('オーバルと教習所だけ')
    expect(row.querySelector('a.time[href*="course=oval"]')).not.toBeNull()
  })

  it('v7の詳細でも、富士は再生のリンクを出さず、タイムは残す（#688）', async () => {
    stubAll()
    history.replaceState(null, '', '/results.html?v=v7&run=pp')
    render(<Results />)
    const table = await waitFor(() => {
      const el = document.querySelector('#run-pp .run-courses')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    expect(table.querySelector('a[href*="course=fuji"]')).toBeNull()
    expect(table.textContent).toContain('3.65')
    expect(table.querySelector('a[href="./?v=v7&course=oval&model=pp"]')).not.toBeNull()
  })
})
