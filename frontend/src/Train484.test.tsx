import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_KEY } from './lib/auth'
import { bestJobId, defaultForm, diffFromDefault, formFromJob, type Job, type Options } from './lib/training'
import { filterJobs } from './TrainParent'
import Train from './Train'

vi.mock('./lib/auth', async (orig) => ({ ...(await orig<typeof import('./lib/auth')>()), authConfig: () => ({ clientId: 'c', apiUrl: 'https://api.example' }) }))

const OPTIONS: Options = {
  modes: { quick: 50000, standard: 200000, deep: 1000000 }, max_timesteps: 1000000, budget: 0.1,
  action_modes: ['continuous', 'discrete', 'lookahead'], reactions: ['none', 'fast', 'human'], hyperparameters: [],
  reward_defaults: { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 },
  limits: { per_user_daily: 50, used_today: 0, remaining_today: 50 },
}
const job = (id: string, over: Partial<Job> = {}): Job => ({
  training_id: id, status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:00:00Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: {}, track_set: { difficulty: 'normal' },
  parent_model_id: null, estimated_cost: 0, actual_cost_estimate: 0, budget: 0.1, error: null,
  evaluation_result: { version: 'v8', has_laps: false, fixed: { completed: 3, courses: 3, total_time: 20, lap_times: {} } },
  ...over,
})
const total = (t: number | null) => ({ evaluation_result: { version: 'v8', has_laps: false, fixed: { completed: 3, courses: 3, total_time: t, lap_times: {} } } })
let trainings: Job[]
let indexRuns: unknown[]

beforeEach(() => {
  trainings = []
  indexRuns = []
  history.replaceState(null, '', '/train.html')
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response
    if (url.includes('index_')) return ok({ runs: indexRuns })
    if (url.includes('benchmark_')) return ok({ courses: [], vehicle: { body: 23 } })
    if (url.endsWith('/trainings/options')) return ok(OPTIONS)
    if (url.endsWith('/trainings/estimate')) return ok({ estimated_cost: 0.0004, seconds: 49, budget: 0.1, allowed: true })
    if (url.endsWith('/trainings') && (init?.method ?? 'GET') === 'GET') return ok({ trainings, limits: OPTIONS.limits })
    return ok({})
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })
const q = (sel: string) => document.querySelector(sel) as HTMLElement

describe('続き学習の候補と結果一覧（#484）', () => {
  it('候補シートに日時・合計・コース・学習量・操作方式・ベストが出て、選べる', async () => {
    const user = userEvent.setup()
    trainings = [
      job('slow', { track_set: { difficulty: 'hard' }, training_config: { timesteps: 200000, action_mode: 'discrete', reaction: 'none', seed: 0 }, ...total(30) }),
      job('fast', total(10)),
    ]
    render(<Train />)
    await user.click(await screen.findByLabelText('続きから学習する'))
    const dialog = screen.getByRole('dialog', { name: '続きから学習する候補' })
    const slow = within(dialog).getByText(/コース: 難しい/).closest('button') as HTMLElement
    expect(slow.textContent).toContain('固定コース 合計 30.0 秒（完走 3/3）')
    expect(slow.textContent).toContain('学習の量: 標準・200,000ステップ')
    expect(slow.textContent).toContain('操作のしかた: 実機と同じ（選択式）')
    expect(q('[data-parent-option="fast"]').textContent).toContain('ベスト')
    expect(q('[data-job="fast"]').textContent).toContain('ベスト')
    await user.click(q('[data-parent-option="slow"]'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(q('#parent').textContent).toContain('合計 30.0 秒')
  })

  it('結果一覧は最新5件から「もっと見る」で増え、状態フィルタとベストのみで絞れる', async () => {
    const user = userEvent.setup()
    trainings = [
      ...Array.from({ length: 5 }, (_, i) => job(`c${i}`, total(20 + i))),
      job('run', { status: 'RUNNING', progress: 0.5, evaluation_result: null }),
      job('fail', { status: 'FAILED', evaluation_result: null, error: '失敗' }),
    ]
    render(<Train />)
    await waitFor(() => expect(document.querySelectorAll('[data-job]')).toHaveLength(5))
    expect(q('#jobs-count').textContent).toBe('7件中 5件を表示')
    await user.click(q('#jobs-more'))
    expect(document.querySelectorAll('[data-job]')).toHaveLength(7)
    await user.click(q('[data-job-filter="active"]'))
    expect([...document.querySelectorAll('[data-job]')].map((e) => e.getAttribute('data-job'))).toEqual(['run'])
    await user.click(q('[data-job-filter="failed"]'))
    expect([...document.querySelectorAll('[data-job]')].map((e) => e.getAttribute('data-job'))).toEqual(['fail'])
    await user.click(q('[data-job-filter="all"]'))
    await user.click(q('#best-only'))
    expect([...document.querySelectorAll('[data-job]')].map((e) => e.getAttribute('data-job'))).toEqual(['c0'])
  })

  it('結果カードから続き・設定を反映でき、取り消しと既定へのリセットができる', async () => {
    const user = userEvent.setup()
    trainings = [job('cont', {
      training_config: { timesteps: 200000, action_mode: 'continuous', reaction: 'fast', seed: 0 },
      reward_config: { speed: 0.4 }, track_set: { difficulty: 'hard' },
    })]
    render(<Train />)
    await user.click(await waitFor(() => { const el = q('[data-continue="cont"]'); expect(el).toBeTruthy(); return el }))
    expect(q('#imported').textContent).toContain('続きから学習する元を選びました')
    expect(q('[data-action="continuous"]').className).toBe('on') // 操作のしかたも元に合わせる
    expect(q('#parent').textContent).not.toContain('最初から')
    expect(q('[data-changed-mark="parent"]')).toBeTruthy()
    await user.click(q('#imported-undo'))
    expect(q('#parent').textContent).toContain('最初から')
    expect(q('[data-action="discrete"]').className).toBe('on')
    await user.click(q('[data-use-settings="cont"]'))
    expect(q('[data-mode="standard"]').className).toBe('on')
    expect(q('[data-course-choice="hard"]').getAttribute('aria-checked')).toBe('true')
    expect(q('#imported-diffs').textContent).toContain('報酬の重み: 速さ')
    await user.click(q('#imported-reset'))
    expect(q('[data-mode="quick"]').className).toBe('on')
    expect(document.querySelector('#imported')).toBeNull()
  })
})

describe('引き継ぎ差分と取り消し（#485）', () => {
  it('共有リンクの引き継ぎは差分チップ・注意・セクションの印がモーダルなしで分かり、既定に戻せる', async () => {
    const user = userEvent.setup()
    indexRuns = [{
      id: 'ppo1', name: 'PPO 速い', kind: 'ppo', created: '2026-12-22T01:00:00Z', summary: { completed: 3, total_time: 20 },
      timesteps: 200000, action_mode: 'continuous', reaction: undefined, reward_config: { speed: 0.3 },
      course_conditions: { shape: 'tough' },
    }]
    history.replaceState(null, '', '/train.html?from=ppo1&v=v8')
    render(<Train />)
    await waitFor(() => expect(q('#imported-diffs')).toBeTruthy())
    for (const text of ['学習の量: 標準', '操作のしかた: なめらか（連続）', 'コース: 難しい', '報酬の重み: 速さ']) {
      expect(q('#imported-diffs').textContent).toContain(text)
    }
    expect(q('#imported-notes').textContent).toContain('人間並みの反応: 保存されていないため、既定の値です')
    for (const section of ['mode', 'action', 'course', 'weights']) expect(q(`[data-changed-mark="${section}"]`)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(q('[data-mode="quick"]')) // 自分で変えたセクションの印は消える
    expect(document.querySelector('[data-changed-mark="mode"]')).toBeNull()
    await user.click(q('#imported-reset'))
    expect(q('[data-action="discrete"]').className).toBe('on')
    expect(document.querySelector('#imported')).toBeNull()
  })

  it('似た結果の「この設定を使う」は遷移せず反映し、取り消せる', async () => {
    const user = userEvent.setup()
    indexRuns = [{
      id: 'sim1', name: '似たモデル', kind: 'ppo', created: '2026-12-22T01:00:00Z',
      summary: { completed: 3, courses: 3, total_time: 20 }, timesteps: 200000, action_mode: 'discrete', reaction: 'fast',
      reward_config: { ...OPTIONS.reward_defaults, speed: 0.3 }, hyperparameters: { learning_rate: 0.0003, gamma: 0.99, gae_lambda: 0.95, clip_range: 0.2, ent_coef: 0, vf_coef: 0.5, n_epochs: 10, batch_size: 256, n_steps: 2048 },
      course_conditions: { shape: 'normal' },
    }]
    render(<Train />)
    await waitFor(() => expect(q('#similar-toggle').textContent).toContain('1件'))
    expect(document.querySelector('[data-similar]')).toBeNull() // 折りたたまれている
    await user.click(q('#similar-toggle'))
    await user.click(q('[data-use-similar="sim1"]'))
    expect(location.pathname).toBe('/train.html')
    expect(q('[data-mode="standard"]').className).toBe('on')
    expect(q('#imported').textContent).toContain('「似たモデル」の設定を入れました')
    await user.click(q('#imported-undo'))
    expect(q('[data-mode="quick"]').className).toBe('on')
    expect(document.querySelector('#imported')).toBeNull()
  })

  it('差分・ベスト・設定変換・絞り込みの純粋関数', () => {
    const form = { ...defaultForm(OPTIONS), mode: 'standard', parent: 'x', weights: { ...OPTIONS.reward_defaults, speed: 0.3 } }
    expect(diffFromDefault(form, OPTIONS).map((d) => d.section)).toEqual(['mode', 'parent', 'weights'])
    expect(diffFromDefault(defaultForm(OPTIONS), OPTIONS)).toEqual([])
    const jobs = [job('a', total(30)), job('b', total(null)), job('c', total(10)), job('d', { status: 'FAILED', ...total(1) })]
    expect(bestJobId(jobs)).toBe('c')
    expect(filterJobs(jobs, 'completed', true, 'c').map((j) => j.training_id)).toEqual(['c'])
    expect(formFromJob(job('x', { track_set: { difficulty: 'expert' }, reward_config: { speed: 0.9 } }), OPTIONS))
      .toMatchObject({ course: 'expert', parent: '', weights: { speed: 0.9 } })
  })
})
