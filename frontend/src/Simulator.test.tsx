import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SESSION_KEY } from './lib/auth'
import Simulator from './Simulator'

vi.mock('./lib/auth', async (orig) => ({ ...(await orig<typeof import('./lib/auth')>()), authConfig: () => ({ clientId: 'c', apiUrl: 'https://api.example' }) }))

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 40], [0, 40]] })
const frames = Array.from({ length: 21 }, (_, i) => [i * 5, 0, 0])
const lap = (t: number) => ({ completed: true, lap_time: t, frames })

function mockFetch(laps: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let body: unknown = {}
    if (url.includes('benchmark_v7')) body = { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ'), course('driving-school', '教習所')], vehicle: { body: 23 } }
    else if (url.includes('benchmark_v9')) body = { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ'), course('suzuka-circuit', '鈴鹿サーキット')], vehicle: { body: 23 } }
    else if (url.includes('benchmark_k2')) body = { courses: [course('suzuka-south', '鈴鹿南コース'), course('suzuka-circuit', '鈴鹿サーキット'), course('tsukuba-circuit', '筑波サーキット'), course('mobility-resort-motegi', 'モビリティリゾートもてぎ')], vehicle: { body: 23 } }
    else if (url.includes('index_')) body = { runs: [] }
    else if (url.endsWith('/laps')) body = { dt: 0.05, laps }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
}

beforeEach(() => {
  history.replaceState(null, '', '/simulator.html?job=t1&v=v9')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('プレビューと同じ5本のコース選択で、走行データが無い筑波サーキットは未計測と出す（#607・#614）', async () => {
  mockFetch({ fuji: lap(1), 'suzuka-circuit': lap(2), 'suzuka-south': lap(3) }) // 過去の学習: 筑波の走行データが無い
  render(<Simulator />)
  await waitFor(() => expect(document.querySelectorAll('#courses [data-id]')).toHaveLength(5))
  expect([...document.querySelectorAll('#courses [data-id]')].map((b) => b.getAttribute('data-id')))
    .toEqual(['fuji', 'suzuka-circuit', 'suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi'])
  expect(document.querySelector('#sub')?.textContent).toContain('富士スピードウェイ: 1.00 秒')
  expect(document.querySelector('canvas#cv')).toBeTruthy() // プレビューと同じ盤面
  await userEvent.setup().click(document.querySelector('[data-id="tsukuba-circuit"]') as HTMLElement)
  expect(document.querySelector('#sub')?.textContent).toContain('筑波サーキット: 未計測')
  expect(await screen.findByText(/まだ計測していません/)).toBeTruthy()
  await userEvent.setup().click(document.querySelector('[data-id="suzuka-south"]') as HTMLElement)
  expect(document.querySelector('#sub')?.textContent).toContain('鈴鹿南コース: 3.00 秒')
  expect(screen.getByRole('link', { name: /学習の結果へ戻る/ }).getAttribute('href')).toBe('train.html')
})

it('v7で評価した過去の学習は、富士も含む3本のまま（アーカイブの画面とは別。#688）', async () => {
  mockFetch({ fuji: lap(1) })
  history.replaceState(null, '', '/simulator.html?job=t1&v=v7')
  render(<Simulator />)
  await waitFor(() => expect(document.querySelectorAll('#courses [data-id]')).toHaveLength(3))
  expect(document.querySelector('#sub')?.textContent).toContain('富士スピードウェイ: 1.00 秒')
})

it('走行データを読めなかったときは、理由と再試行を出す', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/laps')
    ? { ok: false, status: 404, json: async () => ({ error: '走行データがありません' }) }
    : { ok: true, status: 200, json: async () => (url.includes('benchmark_') ? { courses: [], vehicle: { body: 23 } } : { runs: [] }) }) as Response))
  render(<Simulator />)
  expect(await screen.findByText('走行データがありません')).toBeTruthy()
  expect(screen.getByRole('button', { name: '再試行' })).toBeTruthy()
})
