import { cleanup, render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Preview from './Preview'
import type { Run } from './lib/types'

// 旧い条件（v8）の最速AIを、参考として出すボタン（#628）。Preview.test.tsx が400行を超えないよう、別のファイルにした
const frames = Array.from({ length: 21 }, (_, i) => [i * 5, 0, 0])
const lap = { completed: true, lap_time: 1.0, frames }
const course = (id: string, label: string) => ({
  id, label, width: 20, length: 300, min_radius_ratio: 1.2, note: `${label}の説明`,
  centerline: [[0, 0], [100, 0], [100, 40], [0, 40]],
})
// 現在の版は、コースごとのタイムから合計を数える（#632）。完走した本数に、合計を割り振る
const lapTimes = (completed: number, total: number | null) => (total == null ? {}
  : Object.fromEntries(['fuji', 'suzuka-circuit', 'suzuka-south'].map((id, i) => [id, i < completed ? total / completed : null])))
const run = (id: string, name: string, kind: string, completed: number, total: number | null): Run => ({
  id, name, kind, created: '2026-12-22T00:00:00+00:00', summary: { completed, total_time: total, lap_times: lapTimes(completed, total) },
  timesteps: 1000, train_seconds: 5, seed: 1, action_mode: 'continuous', reaction: 'none',
})

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // jsdomには、描画が無い
  history.replaceState(null, '', '/')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('旧い条件の最速AIを、参考として出す（#628）', () => {
  const ppo = (id: string, completed: number, total: number | null, over: Record<string, unknown> = {}) => ({ ...run(id, id, 'ppo', completed, total), ...over })
  const unmeasured = { unmeasured: true }
  const v8Runs = [
    ppo('ppo-slow', 3, 20, { summary: { completed: 3, total_time: 20, lap_times: { oval: 5, fuji: 7, 'suzuka-circuit': 8 } } }),
    ppo('ppo-fast', 3, 13.6, { summary: { completed: 3, total_time: 13.6, lap_times: { oval: 3.05, fuji: 5.0, 'suzuka-circuit': 5.55 } } }),
  ]
  const benchOf = (...ids: string[]) => ({ courses: ids.map((id) => course(id, id === 'fuji' ? '富士スピードウェイ' : id)), vehicle: { body: 23 } })

  function stub(v9Runs: Run[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { oval: lap, fuji: lap, 'suzuka-circuit': lap } }
      if (url.includes('index_k2')) body = { runs: [ppo('ppo-fast', 0, null, unmeasured)] }
      else if (url.includes('index_v8')) body = { runs: v8Runs }
      else if (url.includes('index_v9')) body = { runs: v9Runs }
      else if (url.includes('benchmark_k2')) body = benchOf('suzuka-south')
      else if (url.includes('benchmark_v8')) body = benchOf('oval', 'fuji', 'suzuka-circuit')
      else if (url.includes('benchmark_v9')) body = benchOf('fuji', 'suzuka-circuit')
      return { ok: true, status: 200, json: async () => body } as Response
    }))
  }
  const unmeasuredV9 = () => [run('pure-pursuit', 'Pure Pursuit（基準）', 'pure_pursuit', 3, 10), ppo('ppo-fast', 0, null, unmeasured), ppo('ppo-slow', 0, null, unmeasured)] as Run[]

  it('今の版にもコース集にも、計測済みのAIが無いときは、v8の最速AIを「参考・旧い条件」付きで出す。押すと、遷移せず、v8の走行を再生し、旧い条件だと画面に出す', async () => {
    stub(unmeasuredV9())
    history.replaceState(null, '', '/')
    render(<Preview />)
    const btn = await waitFor(() => {
      const el = document.querySelector('#fastest-ai')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    expect(btn.getAttribute('data-reference')).toBe('true')
    expect(btn.querySelector('.reference-badge')?.textContent).toBe('参考・旧い条件')
    expect(btn.querySelector('.model-name')?.textContent).toBe('ppo-fast') // v8で最速のAI（遅いほうではない）
    expect(btn.querySelector('.run-meta')?.textContent, '成績は、旧い条件（v8）の値').toBe('5.00秒')
    expect(document.querySelector('#reference-notice'), '押す前は、旧い条件の案内を出さない').toBeNull()
    await userEvent.click(btn)
    await waitFor(() => expect(document.querySelector('#reference-notice')).not.toBeNull())
    expect(document.querySelector('#reference-notice')?.textContent).toBe('旧い条件（v8）の走行です。いまの条件（v9）のタイムとは、比べられません。')
    expect(document.querySelector('#sub')?.textContent).toBe('ppo-fast ／ 富士スピードウェイ: 1.00 秒')
    expect(location.search, '版はv9のまま').toBe('?v=v9&course=fuji&model=ppo-fast&fastest=1')
    expect(document.querySelector('#course-notice'), '参考の再生中は、無効なコースの案内を出さない').toBeNull()
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/ppo-fast/laps_v8.json?build='))
    expect(btn.getAttribute('aria-checked')).toBe('true')
  })

  it('v8に無いコース（コース集のコース）を選ぶと、参考の再生をやめ、「未計測」と出る。黙って別の走行を出さない', async () => {
    stub(unmeasuredV9())
    history.replaceState(null, '', '/')
    render(<Preview />)
    const btn = await waitFor(() => {
      const el = document.querySelector('#fastest-ai')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    await userEvent.click(btn)
    await waitFor(() => expect(document.querySelector('#reference-notice')).not.toBeNull())
    await userEvent.click(document.querySelector('#courses button[data-id="suzuka-south"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('#reference-notice')).toBeNull())
    expect(btn.getAttribute('aria-checked')).toBe('false')
    expect(document.querySelector('#unmeasured')?.textContent).toContain('未計測')
    expect(document.querySelector('#sub')?.textContent).toContain('未計測')
  })

  it('今の版に、計測済みのAIがあるときは、参考のボタンを出さず、v8も読まない', async () => {
    stub([run('pure-pursuit', 'Pure Pursuit（基準）', 'pure_pursuit', 3, 10), ppo('ppo-now', 3, 12), ppo('ppo-fast', 0, null, unmeasured)] as Run[])
    history.replaceState(null, '', '/')
    render(<Preview />)
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('index_k2')))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(document.querySelector('#fastest-ai[data-reference="true"]')).toBeNull()
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith(expect.stringContaining('index_v8'))
  })

  it('v9以外の版（v8など）では、参考のボタンを出さない', async () => {
    stub(unmeasuredV9())
    history.replaceState(null, '', '/?v=v8')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#model')).not.toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(document.querySelector('#fastest-ai')).toBeNull()
  })
})

describe('現在の版で、そのコースだけ計測が無いモデル（#632）', () => {
  it('走行を読みに行かず、「未計測」と出す。計測のあるコースは、再生できる', async () => {
    const only = { ...run('pure-pursuit', 'Pure Pursuit（基準）', 'pure_pursuit', 1, 5), summary: { completed: 1, total_time: 5, lap_times: { fuji: 5 } } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { fuji: lap } }
      if (url.includes('index_')) body = { runs: [only] }
      else if (url.includes('benchmark_k2')) body = { courses: [course('suzuka-south', '鈴鹿南コース')], vehicle: { body: 23 } }
      else if (url.includes('benchmark_')) body = { courses: [course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/?v=v9&course=suzuka-south&model=pure-pursuit')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#unmeasured')?.textContent).toContain('未計測'))
    expect(document.querySelector('#sub')?.textContent).toBe('Pure Pursuit（基準） ／ 鈴鹿南コース: 未計測')
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('laps_'))).toBe(false)
    await userEvent.click(document.querySelector('#courses button[data-id="fuji"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toContain('1.00 秒'))
  })
})
