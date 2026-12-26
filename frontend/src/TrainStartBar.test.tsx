import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_KEY } from './lib/auth'
import type { Job } from './lib/training'
import Train from './Train'

// 学習画面の下部固定バー（#478）。Train.test.tsx の行数上限のため、分けている。
// 学習の依頼APIは、偽物に差し替える（本物のAWS・学習は使わない。#25）。
vi.mock('./lib/auth', async (orig) => ({ ...(await orig<typeof import('./lib/auth')>()), authConfig: () => ({ clientId: 'c', apiUrl: 'https://api.example' }) }))

const OPTIONS = {
  modes: { quick: 50000 }, max_timesteps: 1000000, budget: 0.1,
  action_modes: ['discrete'], reactions: ['none'], hyperparameters: [],
  reward_defaults: { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 },
  limits: { per_user_daily: 50, used_today: 3, remaining_today: 47 },
}

const job = (over: Partial<Job> = {}): Job => ({
  training_id: 'new1', status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:35:50Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: {}, track_set: {}, parent_model_id: null,
  estimated_cost: 0.0004, actual_cost_estimate: 0.0004, budget: 0.1, error: null,
  evaluation_result: {
    fixed: { completed: 2, courses: 2, total_time: 21.5, lap_times: { oval: 6.5, fuji: 15 } },
    validation: { episodes: 20, wide: { completion_rate: 0.5, mean_lap_time: 9.5 } }, version: 'v5', has_laps: false,
  },
  ...over,
})

let trainings: Job[]
let estimateReply: { estimated_cost: number; seconds: number; budget: number; allowed: boolean; reason?: string }

beforeEach(() => {
  trainings = []
  estimateReply = { estimated_cost: 0.0004, seconds: 49, budget: 0.1, allowed: true }
  history.replaceState(null, '', '/train.html')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    if (url.endsWith('/trainings/options')) return ok(OPTIONS)
    if (url.endsWith('/trainings/estimate')) return ok(estimateReply)
    if (url.endsWith('/trainings') && init?.method === 'POST') {
      return ok({ training: job({ status: 'QUEUED', progress: 0, evaluation_result: null }), limits: { ...OPTIONS.limits, remaining_today: 46 } }, 202)
    }
    if (url.endsWith('/trainings')) return ok({ trainings, limits: OPTIONS.limits })
    return ok({}, 404)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear() })

describe('学習画面の下部固定バー（#478）', () => {
  it('概算・今日の残り・開始ボタンは、画面下部の固定バーに常時出る', async () => {
    render(<Train />)
    const start = await screen.findByRole('button', { name: /学習を始める/ })
    const bar = document.querySelector('#train-start-bar') as HTMLElement
    expect(bar.className).toContain('bottom-bar')
    expect(bar.contains(start)).toBe(true)
    expect(start.textContent).toContain('今日の残り 47回')
    await waitFor(() => expect(bar.querySelector('#estimate')?.textContent).toContain('概算 $0.0004・約49秒'))
    expect(bar.querySelector('#estimate')?.textContent).toContain('上限 $0.100')
    expect(document.querySelector('#train-form #start'), '開始ボタンはフォーム末尾には無い').toBeNull()
    expect(document.querySelector('#start-reason')).toBeNull() // 始められるときは、理由を出さない
  })

  it('概算で始められないときは、理由を固定バーの直上に出し、ボタンを押せなくする', async () => {
    estimateReply = { estimated_cost: 0.2, seconds: 49, budget: 0.1, allowed: false, reason: '概算が上限を超えています' }
    render(<Train />)
    const start = await screen.findByRole('button', { name: /学習を始める/ })
    await waitFor(() => expect(document.querySelector('#start-reason')?.textContent).toContain('概算が上限を超えています'))
    expect((start as HTMLButtonElement).disabled).toBe(true)
    expect(document.querySelector('#train-start-bar')?.contains(document.querySelector('#start-reason'))).toBe(true)
  })

  it('学習を始めると、新しいカードが強調され、「結果を見る」でそのカードへ移れる', async () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    const user = userEvent.setup()
    render(<Train />)
    await user.click(await screen.findByRole('button', { name: /学習を始める/ }))
    const card = await waitFor(() => {
      const c = document.querySelector('[data-job="new1"]') as HTMLElement
      expect(c).toBeTruthy()
      return c
    })
    expect(card.className).toContain('highlighted')
    expect(scroll).toHaveBeenCalled() // 開始直後に、新しいカードへ移る
    scroll.mockClear()
    await user.click(screen.getByRole('button', { name: '結果を見る' }))
    expect(scroll).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '通知を閉じる' })) // 通知は閉じられる（強調は残る）
    expect(document.querySelector('#train-message')).toBeNull()
    expect(card.className).toContain('highlighted')
  })

  it('始めた学習が完了したら、固定バーで知らせる', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<Train />)
    fireEvent.click(await screen.findByRole('button', { name: /学習を始める/ }))
    await waitFor(() => expect(document.querySelector('[data-job="new1"]')).toBeTruthy())
    trainings = [job()] // 次の取り直しで、完了になっている
    await act(async () => { await vi.advanceTimersByTimeAsync(5200) })
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('学習が完了しました'))
    expect(screen.getByRole('button', { name: '結果を見る' })).toBeTruthy()
    expect(document.querySelector('[data-job="new1"]')?.className).toContain('highlighted')
  })
})
