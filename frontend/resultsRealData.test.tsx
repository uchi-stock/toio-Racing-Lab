// 走行履歴の表（現在の版）を、リポジトリの本物の結果データで描き、全行・全リンクを確かめる（#632・#626）。
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Results from './src/Results'
import { isPlayable } from './src/lib/query'

const COURSES = ['fuji', 'suzuka-circuit', 'suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi']

beforeEach(() => {
  history.replaceState(null, '', '/results.html')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const file = url.split('?')[0]
    return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(`../app/${file}`, 'utf-8')) } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function allRows() {
  const { container } = render(<Results />)
  await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]').length).toBeGreaterThan(0))
  // 「もっと見る」を、全件が出るまで押す（fireEvent は、押すたびに描き直す）
  for (let more = container.querySelector('#show-more'); more; more = container.querySelector('#show-more')) fireEvent.click(more)
  return { container, rows: [...container.querySelectorAll('#table tr[data-run-row]')] }
}

const cellsOf = (row: Element) => [...row.querySelectorAll('td')].slice(1, 1 + COURSES.length)
const totalOf = (row: Element) => row.querySelector('td.sum')?.firstChild?.textContent ?? ''

describe('走行履歴の現在の表（本物の結果データ）', () => {
  it('列は5コースで、オーバルは無い', async () => {
    const { container } = await allRows()
    expect([...container.querySelectorAll('#table col')].map((c) => c.getAttribute('data-col'))).toEqual(['model', ...COURSES, 'total', 'created'])
  })

  it('全行で、合計が、表の5つの数字の足し算と一致する。順位は、合計の小さい順（未完走は、後ろ）', async () => {
    const { rows } = await allRows()
    const totals: number[] = []
    for (const row of rows) {
      const times = cellsOf(row).map((c) => Number(c.textContent)).filter((t) => !Number.isNaN(t))
      const id = row.getAttribute('data-run-row')
      if (times.length === 0) continue
      expect(totalOf(row), `${id} の合計`).toBe(times.reduce((a, b) => a + b, 0).toFixed(2))
      if (times.length === COURSES.length) totals.push(Number(totalOf(row)))
    }
    expect(totals.length).toBeGreaterThan(0)
    expect(totals).toEqual([...totals].sort((a, b) => a - b))
    expect(rows.slice(0, totals.length).map((r) => Number(totalOf(r))), '全コース完走の行が、先頭に並ぶ').toEqual(totals)
  })

  it('基準・先読みのPure Pursuit・Adaptiveの合計が正しい', async () => {
    const { container } = await allRows()
    const total = (id: string) => totalOf(container.querySelector(`[data-run-row="${id}"]`) as Element)
    expect(total('pure-pursuit')).toBe('55.10')
    expect(total('adaptive-pure-pursuit')).toBe('27.95')
    expect(total('pure-pursuit-lookahead-speed')).toBe('27.95')
  })

  it('全てのセルが押せて、そのコース・その行のモデルの走行を開く。開く先の走行データがある', async () => {
    const { rows } = await allRows()
    for (const row of rows) {
      const model = row.getAttribute('data-run-row') as string
      for (const [i, cell] of cellsOf(row).entries()) {
        const a = cell.querySelector('a.time')
        const q = new URLSearchParams(a?.getAttribute('href')?.split('?')[1] ?? '')
        expect([q.get('v'), q.get('course'), q.get('model')]).toEqual(['v9', COURSES[i], model])
        expect(isPlayable('v9', COURSES[i])).toBe(true)
        if (Number.isNaN(Number(cell.textContent))) continue // 未計測・未完走は、走行データを確かめない
        const source = ['fuji', 'suzuka-circuit'].includes(COURSES[i]) ? 'v9' : 'k2'
        const laps = JSON.parse(readFileSync(`../app/results/${model}/laps_${source}.json`, 'utf-8')) as { laps: Record<string, { lap_time: number }> }
        expect(laps.laps[COURSES[i]].lap_time.toFixed(2), `${model} の ${COURSES[i]}`).toBe(cell.textContent)
      }
    }
  })
})
