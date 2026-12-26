import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SESSION_KEY } from './lib/auth'
import Train from './Train'

// 学習の依頼API（#141）は、偽物に差し替える。本物のAWS・学習は、使わない（#25）。
vi.mock('./lib/auth', async (orig) => ({ ...(await orig<typeof import('./lib/auth')>()), authConfig: () => ({ clientId: 'c', apiUrl: 'https://api.example' }) }))

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 40], [0, 40]] })
const OPTIONS = {
  modes: { quick: 50000 }, max_timesteps: 1000000, budget: 0.1, action_modes: ['discrete'], reactions: ['none'], hyperparameters: [],
  reward_defaults: {}, limits: { per_user_daily: 50, used_today: 3, remaining_today: 47 },
}
const job = (id: string, version: string, courseId: string) => ({
  training_id: id, status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:35:50Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: {}, track_set: {}, parent_model_id: null,
  estimated_cost: 0, actual_cost_estimate: 0, budget: 0.1, error: null,
  evaluation_result: { fixed: { completed: 1, courses: 1, total_time: 6, lap_times: { [courseId]: 6 } }, version, has_laps: true },
})

const reply = (url: string): unknown => {
  if (url.includes('index_')) return { runs: [] }
  if (url.includes('benchmark_v7')) return { courses: [course('driving-school', '教習所')] }
  if (url.includes('benchmark_k2')) return { courses: [course('suzuka-south', '鈴鹿南コース'), course('suzuka-circuit', '鈴鹿サーキット')] }
  if (url.includes('benchmark_v9')) return { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ'), course('suzuka-circuit', '鈴鹿サーキット')] }
  if (url.endsWith('/options')) return OPTIONS
  if (url.endsWith('/estimate')) return { estimated_cost: 0, seconds: 1, budget: 0.1, allowed: true }
  return { trainings: [job('new', 'v9', 'suzuka-circuit'), job('old', 'v7', 'driving-school')], limits: OPTIONS.limits }
}

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

it('学習の結果の表は、計測した版のコースで出す。前の版（教習所を含むv7）も、今の版（v9）も、正しく出る（#339）', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => reply(url) }) as Response))
  render(<Train />)
  await waitFor(() => expect(document.querySelectorAll('[data-job] .run-courses')).toHaveLength(2))
  expect(document.querySelector('[data-job="new"] .run-courses')?.textContent).toContain('鈴鹿南コース未計測') // 表は全パターン。計測していない鈴鹿南は未計測（#476）
  expect(document.querySelector('[data-job="old"] .run-courses')?.textContent).toBe('教習所6.00')
})

it('現在の版（v9）のシミュレーターは、版を引き継いで別ページへ遷移する（#607）', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => reply(url) }) as Response))
  render(<Train />)
  const link = await waitFor(() => {
    const el = document.querySelector('a[data-sim="new"]')
    expect(el).toBeTruthy()
    return el as HTMLElement
  })
  expect(link.getAttribute('href')).toBe('simulator.html?job=new&v=v9')
})
