import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_HYPERPARAMETERS } from './lib/runs'
import { defaultForm, type Form, type Job, type Options } from './lib/training'
import type { Run } from './lib/types'
import { SimilarRuns } from './TrainSimilar'

const defaults = { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 }
const OPTIONS: Options = {
  modes: { quick: 50000, standard: 200000 }, max_timesteps: 1000000, budget: 0.1, action_modes: ['discrete'], reactions: ['none'], hyperparameters: [],
  reward_defaults: defaults, limits: { per_user_daily: 50, used_today: 0, remaining_today: 50 },
}
const form = (over: Partial<Form> = {}): Form => ({ ...defaultForm(OPTIONS), ...over })
const run = (id: string, over: Partial<Run> = {}): Run => ({
  id, name: `モデル ${id}`, kind: 'ppo', created: '2026-12-22T01:00:00Z', summary: { completed: 3, courses: 3, total_time: 20 },
  timesteps: 50000, action_mode: 'discrete', reaction: 'none', reward_config: defaults, hyperparameters: DEFAULT_HYPERPARAMETERS, course_conditions: { shape: 'normal' }, ...over,
})
const job: Job = {
  training_id: 't1', status: 'COMPLETED', progress: 1, created_at: '2026-12-23T01:00:00Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: {}, track_set: { difficulty: 'normal' }, parent_model_id: null,
  estimated_cost: 0, actual_cost_estimate: 0, budget: 0.1, error: null,
  evaluation_result: { fixed: { completed: 2, courses: 3, total_time: null, lap_times: {} } },
}

let published: Record<string, Run[]>
beforeEach(() => {
  published = { v9: [], v8: [] }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const runs = published[url.includes('_v9') ? 'v9' : 'v8']
    return { ok: true, status: 200, json: async () => (url.includes('index_') ? { runs } : { courses: [] }) } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const q = (sel: string) => document.querySelector(sel) as HTMLElement

describe('似た過去の結果の欄（#335）', () => {
  it('タイム・完走・学習の量・日時・違いと、詳細と引き継ぎのリンクが出る。以前のコースで計測した結果は、その旨も出る', async () => {
    published.v8 = [run('a', { timesteps: 200000 })]
    published.v9 = [run('a', { timesteps: 200000, unmeasured: true }), run('b', { unmeasured: true, reward_config: { ...defaults, speed: 0.2 } })]
    render(<SimilarRuns form={form()} options={OPTIONS} jobs={[]} onApply={vi.fn()} />)
    await waitFor(() => expect(q('#similar-toggle').textContent).toContain('2件')) // 件数だけ出して折りたたむ（#485）
    expect(q('[data-similar]')).toBeNull()
    await userEvent.setup().click(q('#similar-toggle'))
    await waitFor(() => expect(q('[data-similar="a"]')).toBeTruthy())
    const a = q('[data-similar="a"]')
    for (const text of ['モデル a', '合計 20.0 秒（完走 3/3）', '以前のコース（v8）で計測', '200,000ステップ', '2026-12-22 10:00 (JST)', '違い: 学習の量']) expect(a.textContent).toContain(text)
    expect([...a.querySelectorAll('a')].map((x) => x.getAttribute('href'))).toEqual(['results.html?v=v8&run=a'])
    expect(a.querySelector('[data-use-similar="a"]')?.textContent).toBe('この設定を使う') // 遷移せず反映（#485）
    expect(q('[data-similar="b"]').textContent).toContain('未計測')
    expect(q('#same-setting')).toBeNull()
  })

  it('全く同じ設定の結果があると、日時・タイムと、種の注意が出る。設定を変えると、消える', async () => {
    published.v9 = [run('a')]
    const { rerender } = render(<SimilarRuns form={form()} options={OPTIONS} jobs={[]} />)
    await waitFor(() => expect(q('#same-setting')).toBeTruthy())
    expect(q('#same-setting').textContent).toContain('同じ設定の学習が、すでにあります（2026-12-22 10:00 (JST)・合計 20.0 秒（完走 3/3））。もう一度回すと、時間と費用がかかります')
    expect(q('#same-setting').textContent).toContain('種が違うと')
    expect(q('#same-setting').textContent).toContain('いつも同じ種')
    rerender(<SimilarRuns form={form({ mode: 'standard' })} options={OPTIONS} jobs={[]} />)
    expect(q('#same-setting')).toBeNull()
    rerender(<SimilarRuns form={form({ course: 'hard' })} options={OPTIONS} jobs={[]} />)
    expect(screen.getByText('似た設定の結果は、ありません。')).toBeTruthy()
  })

  it('設定の記録が足りない古い結果は、除いた件数だけを出す', async () => {
    published.v9 = [run('old', { reward_config: { progress: 1 } })]
    render(<SimilarRuns form={form()} options={OPTIONS} jobs={[]} />)
    await waitFor(() => expect(q('#similar-excluded')).toBeTruthy())
    expect(q('#similar-excluded').textContent).toContain('1件')
    expect(q('[data-similar]')).toBeNull()
  })

  it('公開している結果を読めなくても、自分の学習とは比べる。版の記録が無い学習は、詳細のリンクを出さない', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 }) as Response))
    render(<SimilarRuns form={form()} options={OPTIONS} jobs={[{ ...job, track_set: { difficulty: 'easy' } }]} onApply={vi.fn()} />)
    await waitFor(() => expect(q('#similar-error')).toBeTruthy())
    await userEvent.setup().click(q('#similar-toggle'))
    expect(q('[data-similar="cloud-t1"]').textContent).toContain('未完走あり（完走 2/3）・以前のコースで計測・学習のコースは、以前の「易しい」')
    expect(q('#same-setting').textContent).toContain('完走 2/3') // 注意にも、完走数と、条件の違いが出る
    expect(q('#same-setting').textContent).toContain('以前の「易しい」')
    expect([...q('[data-similar="cloud-t1"]').querySelectorAll('a')]).toEqual([])
    expect(q('[data-use-similar="cloud-t1"]').textContent).toBe('この設定を使う')
  })
})
