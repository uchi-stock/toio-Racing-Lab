import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InfoScreen, { validationText } from './Info'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, note: `${label}の説明`, centerline: [[0, 0], [100, 0], [100, 40]] })
const ppo: Run = {
  id: 'ppo-a', name: 'PPO A', kind: 'ppo', created: '2026-12-22T01:35:50.123456+00:00', summary: { completed: 3, total_time: 9 },
  timesteps: 200000, train_seconds: 30, seed: 7, action_mode: 'discrete', reaction: 'human', reward_config: { speed: 0.3 },
}
const pp: Run = { id: 'pure-pursuit', name: 'Pure Pursuit（基準）', kind: 'pure-pursuit', created: '2026-12-22T00:00:00+00:00', summary: { completed: 3, total_time: 10 } }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('index_') ? { runs: [pp, ppo] } : { courses: [course('oval', 'オーバルなど'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('InfoScreen', () => {
  it('選んでいたコース・モデルの情報を出す。登録日時は日本時間。戻るリンクは、選択を引き継ぐ', async () => {
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=ppo-a')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('富士スピードウェイ'))
    const text = document.querySelector('#info')?.textContent ?? ''
    expect(text).toContain('登録日時: 2026-12-22 10:35:50 (JST)')
    expect(text).toContain('人間並み（判断0.25秒・遅れ0.3秒）')
    expect(text).toContain('選択式（実機相当の13種類）')
    expect(text).toContain('コースアウト: その時点で終了') // offtrack の無い古い結果
    expect(text).toContain('学習: 200,000 ステップ、30 秒、シード 7')
    expect(text).toContain('speed 0.3') // 指定した重み
    expect(text).toContain('progress 1') // 指定が無い重みは、既定値
    expect(document.querySelector('#back')?.getAttribute('href')).toBe('./?v=v5&course=fuji&model=ppo-a')
  })

  it('実寸の版には印刷リンクが出る（v5は版ごとのフォルダ）', async () => {
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info a[href="print/v5/fuji-a4.pdf"]')).not.toBeNull())
    expect(document.querySelector('#info a[href="print/v5/fuji-a3-mat.pdf"]')).not.toBeNull()
    expect(document.querySelector('#info')?.textContent).toContain('学習なしの従来制御')
  })

  it('旧版（v2）には、印刷リンクが出ない', async () => {
    history.replaceState(null, '', '/info.html?v=v2&course=fuji&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('富士スピードウェイ'))
    expect(document.querySelector('#info a[href*="-a4.pdf"]')).toBeNull()
  })

  it('指定が無いときは、最初のコースを出す', async () => {
    history.replaceState(null, '', '/info.html')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('オーバルなど'))
  })

  it('読み込めないときは、その旨を出す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }) as Response))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    history.replaceState(null, '', '/info.html')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toBe('読み込めませんでした。'))
  })

  it('スピンして再開で計測した結果には、その旨が出る（#82）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: [{ ...pp, offtrack: 'respawn' }] } : { courses: [course('oval', 'オーバルなど')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v5&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('コースアウト: その場でスピンし、道路中央へ移動して再開'))
  })

  it('検証の成績が、広い道と、学習と同じ条件の2つ出る（#123）', async () => {
    const run = { ...pp, validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.58 }, same: { completion_rate: 0.95, mean_lap_time: 7.03 } } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: [run] } : { courses: [course('oval', 'オーバルなど')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v5&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('広いランダムな道 20本）: 完走 100%・平均 9.58秒'))
    expect(document.querySelector('#info')?.textContent).toContain('学習と同じ条件の、別のコース 20本）: 完走 95%・平均 7.03秒')
  })

  it('完走できなかった検証は、タイムを出さない。同じ条件が無ければ、1つだけ出る', () => {
    expect(validationText({ completion_rate: 0, mean_lap_time: null })).toBe('完走 0%')
    expect(validationText({ completion_rate: 0.5, mean_lap_time: 12.345 })).toBe('完走 50%・平均 12.35秒')
  })
})
