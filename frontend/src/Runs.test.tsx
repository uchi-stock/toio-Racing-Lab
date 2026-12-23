import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Runs from './Runs'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][] })
const RUNS: Run[] = [
  { id: 'pp', name: 'Pure Pursuit（基準）', kind: 'pure_pursuit', action_mode: 'discrete', created: '2026-12-22T00:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 10, lap_times: { oval: 4, fuji: 6 }, respawns: { oval: 0, fuji: 0 } } },
  { id: 'a', name: 'PPO 遅い', kind: 'ppo', action_mode: 'discrete', created: '2026-12-22T01:00:00+00:00', timesteps: 200000, train_seconds: 172.8,
    reward_config: { progress: 1.0, speed: 0.3 }, hyperparameters: { learning_rate: 0.0003 },
    summary: { completed: 2, courses: 2, total_time: 30, lap_times: { oval: 10, fuji: 20 }, respawns: { oval: 1, fuji: 4 } },
    validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.5 }, same: { completion_rate: 0.5, mean_lap_time: 20 } } },
  { id: 'b', name: 'PPO 速い', kind: 'ppo', action_mode: 'discrete', archived: true, created: '2026-12-22T02:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 20, lap_times: { oval: 8, fuji: 12 }, respawns: { oval: 0, fuji: 2 } } },
]

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('index_') ? { runs: RUNS } : { courses: [course('oval', 'オーバルなど'), course('fuji', '富士スピードウェイ')], vehicle: { body: 18 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const ids = (c: HTMLElement) => [...c.querySelectorAll('.run-card')].map((e) => e.getAttribute('data-run'))

describe('Runs（学習結果の一覧）', () => {
  it('モデルごとのカードを出し、初めは、固定コースの合計が速い順', async () => {
    const { container } = render(<Runs />)
    await waitFor(() => expect(container.querySelectorAll('.run-card').length).toBe(3))
    expect(ids(container)).toEqual(['pp', 'b', 'a'])
  })

  it('成績: 合計・基準との差・コース別のタイムとコースアウト・検証を出す', async () => {
    const { container } = render(<Runs />)
    await waitFor(() => expect(container.querySelectorAll('.run-card').length).toBe(3))
    const card = container.querySelector('[data-run="a"]') as HTMLElement
    expect(card.textContent).toContain('30.00 秒')
    expect(card.textContent).toContain('基準の 3.0 倍')
    expect(card.textContent).toContain('コースアウト 4回')
    expect(card.textContent).toContain('広い道（20本）: 完走 100%（平均 9.50 秒）')
    expect(card.textContent).toContain('学習と同じ条件（20本）: 完走 50%（平均 20.00 秒）')
    expect((card.querySelector('.run-courses a') as HTMLAnchorElement).getAttribute('href')).toBe('./?v=v5&course=oval&model=a')
    expect(container.querySelector('[data-run="pp"] .tag')?.textContent).toBe('基準')
    expect(container.querySelector('[data-run="b"] .archived-tag')?.textContent).toBe('アーカイブ')
  })

  it('パラメータ: 学習の回数・所要時間と、初期値と違う報酬を強調する', async () => {
    const { container } = render(<Runs />)
    await waitFor(() => expect(container.querySelectorAll('.run-card').length).toBe(3))
    const card = container.querySelector('[data-run="a"]') as HTMLElement
    expect(card.textContent).toContain('200,000 ステップ')
    expect(card.textContent).toContain('2分53秒')
    const changed = [...card.querySelectorAll('dd.changed')].map((e) => e.textContent)
    expect(changed).toContain('0.3（初期値 0.1）') // 速度の評価
    expect(card.querySelector('summary')?.textContent).toContain('初期値と違う報酬')
    expect(container.querySelector('[data-run="pp"] summary')?.textContent).not.toContain('初期値と違う報酬') // 基準には、報酬が無い
  })

  it('並べ替え: 新しい順に切り替わる', async () => {
    const { container } = render(<Runs />)
    await waitFor(() => expect(container.querySelectorAll('.run-card').length).toBe(3))
    fireEvent.click(container.querySelector('#sort button[data-sort="newest"]') as HTMLElement)
    expect(ids(container)).toEqual(['b', 'a', 'pp'])
  })

  it('第三の種別（先読み調整）: タグを付け、同じ操作方式の基準と比べる。報酬の欄は出さない（#171）', async () => {
    const ad: Run = {
      id: 'ad', name: 'Adaptive Pure Pursuit（先読み調整）', kind: 'adaptive_pure_pursuit', action_mode: 'discrete', created: '2026-12-22T03:00:00+00:00',
      summary: { completed: 2, courses: 2, total_time: 12, lap_times: { oval: 5, fuji: 7 }, respawns: { oval: 0, fuji: 0 } },
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: [...RUNS, ad] } : { courses: [course('oval', 'オーバルなど'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    const { container } = render(<Runs />)
    await waitFor(() => expect(container.querySelectorAll('.run-card').length).toBe(4))
    const card = container.querySelector('[data-run="ad"]') as HTMLElement
    expect(card.querySelector('.tag')?.textContent).toBe('先読み調整')
    expect(card.textContent).toContain('基準の 1.2 倍')
    expect(card.querySelector('summary')?.textContent ?? '').not.toContain('初期値と違う報酬')
    expect(container.querySelector('[data-run="a"] .tag')).toBeNull() // PPOには、種別のタグを付けない
  })

  it('読み込めないときは、その旨を出す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }) as Response))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container } = render(<Runs />)
    await waitFor(() => expect(container.textContent).toContain('読み込めませんでした'))
  })
})
