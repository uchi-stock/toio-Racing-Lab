import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_KEY } from './lib/auth'
import type { Job } from './lib/training'
import type { Run } from './lib/types'
import Results from './Results'

// 自分のクラウド学習の結果を、走行結果の表に並べる（#250）。本物のAPIは、使わない（偽物に差し替える）。
vi.mock('./lib/auth', async (orig) => ({ ...(await orig<typeof import('./lib/auth')>()), authConfig: () => ({ clientId: 'c', apiUrl: 'https://api.example' }) }))

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][] })
const STATIC_RUNS: Run[] = [
  { id: 'pp', name: 'Pure Pursuit（基準）', kind: 'pure_pursuit', action_mode: 'discrete', created: '2026-12-22T00:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 10, lap_times: { oval: 4, fuji: 6 } } },
  { id: 'a', name: 'PPO 固定', kind: 'ppo', action_mode: 'discrete', created: '2026-12-22T01:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 30, lap_times: { oval: 10, fuji: 20 } } },
]
const job = (id: string, over: Partial<Job> = {}, version = 'v5'): Job => ({
  training_id: id, status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:35:50Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: { speed: 0.3 },
  track_set: { difficulty: 'standard', fit_a4: true, min_radius_ratio: 0.4 }, parent_model_id: null,
  estimated_cost: 0.0004, actual_cost_estimate: 0.0004, budget: 0.1, error: null,
  evaluation_result: { fixed: { completed: 2, courses: 2, total_time: 9, lap_times: { oval: 4, fuji: 5 } }, version, has_laps: true },
  ...over,
})

let jobs: Job[]
let trainingsFails: boolean
let calls: string[]

beforeEach(() => {
  jobs = [job('t1'), job('t2', {}, 'v4'), job('t3', { status: 'RUNNING' }), job('t4', { status: 'FAILED' }), job('t5', { parent_model_id: 't1', created_at: '2026-12-22T02:00:00Z' })]
  trainingsFails = false
  calls = []
  history.replaceState(null, '', '/results.html?v=v5')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url)
    const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    if (url.endsWith('/trainings')) return trainingsFails ? ok({ error: 'x' }, 500) : ok({ trainings: jobs, limits: { per_user_daily: 50, used_today: 0, remaining_today: 50 } })
    if (url.includes('index_')) return ok({ runs: STATIC_RUNS })
    return ok({ courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

const rowIds = (c: HTMLElement) => [...c.querySelectorAll('#table tr[data-run-row]')].map((e) => e.getAttribute('data-run-row'))
const modal = (c: HTMLElement) => c.querySelector('.sheet') as HTMLElement | null
const openDetail = (c: HTMLElement, id: string) => fireEvent.click(c.querySelector(`[data-run-row="${id}"] a.name-link`) as HTMLElement)

describe('走行結果: 自分のクラウド学習（#250）', () => {
  it('ログイン中、同じ版の、完了した自分の学習だけが、表に並ぶ（印付き）。別の版・実行中・失敗は、並ばない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(rowIds(container)).toContain('cloud-t1'))
    expect(rowIds(container).sort()).toEqual(['a', 'cloud-t1', 'cloud-t5', 'pp'])
    const tag = container.querySelector('[data-run-row="cloud-t1"] .mine-tag')
    expect(tag?.textContent).toBe('自分の学習')
    expect(container.querySelector('[data-run-row="a"] .mine-tag')).toBeNull() // 固定コースの結果には、付かない
    expect(container.querySelector('[data-run-row="cloud-t1"] a.name-link')?.textContent).toBe('自分の学習 12-22 10:35')
    expect(container.querySelector('#cloud-error')).toBeNull()
  })

  it('種類の絞り込みに「自分の学習」が出る。押すと、自分の学習だけになり、基準は消えない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(rowIds(container)).toContain('cloud-t1'))
    fireEvent.click(container.querySelector('#kind-filter button[data-kind="mine"]') as HTMLElement)
    expect(rowIds(container).sort()).toEqual(['cloud-t1', 'cloud-t5'])
    fireEvent.click(container.querySelector('#kind-filter button[data-kind="ppo"]') as HTMLElement) // AI（学習）には、自分の学習も含まれる
    expect(rowIds(container)).toContain('cloud-t1')
    openDetail(container, 'cloud-t1')
    expect(modal(container)?.textContent).toContain('基準との差') // 基準は、絞る前の全体から選ぶ
  })

  it('詳細のモーダル: 基準との差・学習のパラメータ・続きの元・「この設定で学習する」が、他の結果と同じに使える', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(rowIds(container)).toContain('cloud-t5'))
    openDetail(container, 'cloud-t1')
    const sheet = modal(container) as HTMLElement
    expect(sheet.querySelector('h2')?.textContent).toBe('自分の学習 12-22 10:35')
    expect(sheet.querySelector('.mine-tag')?.textContent).toBe('自分の学習')
    expect(sheet.querySelector('.cmp')?.textContent).toBe('基準との差 −1.00 秒（10.0%速い）') // 9 対 基準10
    expect(sheet.textContent).toContain('50,000 ステップ')
    expect(sheet.textContent).toContain('A4に収まる細い道')
    expect((sheet.querySelector('a#train-from') as HTMLAnchorElement).getAttribute('href')).toBe('train.html?from=cloud-t1&v=v5')
    expect(location.search).toBe('?v=v5&run=cloud-t1') // アドレスで、共有できる
    fireEvent.click(container.querySelector('#run-next') as HTMLElement) // 前へ・次へも、同じ並びで使える
    expect(modal(container)?.querySelector('h2')?.textContent).not.toBe('自分の学習 12-22 10:35')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(modal(container)).toBeNull())
    openDetail(container, 'cloud-t5')
    expect(modal(container)?.textContent).toContain('自分の学習 12-22 10:35') // 続きの元: t1
  })

  it('版を切り替えると、その版で評価された自分の学習に、入れ替わる', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(rowIds(container)).toContain('cloud-t1'))
    fireEvent.click(container.querySelector('#ver button[data-ver="v4"]') as HTMLElement)
    await waitFor(() => expect(rowIds(container)).toContain('cloud-t2'))
    expect(rowIds(container)).not.toContain('cloud-t1')
    expect(calls.filter((u) => u.endsWith('/trainings'))).toHaveLength(1) // 版を変えても、一覧は取り直さない
  })

  it('ログイン前は、学習の一覧を呼ばず、固定コースの結果だけを出す。「自分の学習」の絞り込みも出ない', async () => {
    localStorage.clear()
    const { container } = render(<Results />)
    await waitFor(() => expect(rowIds(container)).toEqual(expect.arrayContaining(['pp', 'a'])))
    expect(rowIds(container).sort()).toEqual(['a', 'pp'])
    expect(calls.some((u) => u.endsWith('/trainings'))).toBe(false)
    expect(container.querySelector('#kind-filter button[data-kind="mine"]')).toBeNull()
  })

  it('学習の一覧を読み込めないときは、固定コースの結果は、そのまま出し、一言、出す', async () => {
    trainingsFails = true
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelector('#cloud-error')).toBeTruthy())
    expect(container.querySelector('#cloud-error')?.textContent).toContain('固定コースの結果だけ')
    expect(rowIds(container).sort()).toEqual(['a', 'pp'])
  })
})
