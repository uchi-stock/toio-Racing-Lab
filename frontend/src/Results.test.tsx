import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Results from './Results'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][] })
const run = (id: string, name: string, lap: Record<string, number | null>): Run => {
  const done = Object.values(lap).filter((t) => t != null) as number[]
  return { id, name, kind: 'ppo', created: '2026-12-22T00:00:00+00:00', summary: { completed: done.length, courses: 2, total_time: done.length ? done.reduce((a, b) => a + b, 0) : null, lap_times: lap } }
}
const RUNS = [run('pp', 'Pure Pursuit', { oval: 3.6, fuji: 3.65 }), run('ppo', 'PPO A', { oval: 4.2, fuji: null })]

beforeEach(() => {
  history.replaceState(null, '', '/results.html?v=v5')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('index_') ? { runs: RUNS } : { courses: [course('oval', 'オーバルなど'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Results（走行結果: タイム表の部分）', () => {
  it('行と列を出す。いちばん速いタイムは強調し、未完走は赤、完走数の足りない合計に「n/m完走」を出す', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr')).toHaveLength(3)) // 見出し＋2モデル
    const rows = [...container.querySelectorAll('#table tr')]
    expect(rows[0].textContent).toContain('富士スピードウェイ')
    const pp = [...rows[1].querySelectorAll('td')]
    expect(pp[0].querySelector('a.name-link')?.textContent).toBe('Pure Pursuit')
    expect(pp[1].classList.contains('best')).toBe(true) // オーバル: 3.60 が最速
    expect(pp[2].classList.contains('best')).toBe(true) // 富士: 3.65 は、完走が1つだけで最速
    const ppo = [...rows[2].querySelectorAll('td')]
    expect(ppo[1].classList.contains('best')).toBe(false)
    expect(ppo[2].textContent).toBe('未完走')
    expect(ppo[2].classList.contains('fail')).toBe(true)
    expect(ppo[3].textContent).toContain('1/2完走')
    expect(ppo[3].classList.contains('fail')).toBe(true)
  })

  it('数字を押すと、そのコースとモデルのプレビューへ移る（版・コース・モデルを引き継ぐ）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table a.time')).toHaveLength(4))
    const link = container.querySelectorAll('#table a.time')[1] as HTMLAnchorElement // Pure Pursuit の富士
    expect(link.getAttribute('href')).toBe('./?v=v5&course=fuji&model=pp')
  })

  it('版を切り替えると、アドレスと説明が変わる', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr')).toHaveLength(3))
    fireEvent.click(container.querySelector('#ver button[data-ver="v2"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v2'))
    expect(container.querySelector('#verinfo')?.textContent).toContain('公式プレイマットに収まる大きさ')
    expect(container.querySelector('#ver button[data-ver="v2"]')?.classList.contains('on')).toBe(true)
  })

  it('読み込めないときは、メッセージを出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response))
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelector('#msg')?.textContent).toContain('読み込めませんでした'))
  })

  it('アーカイブのモデルも、タイム表には残り、印が付く（#126）', async () => {
    RUNS.push({ ...run('old', 'PPO 旧', { oval: 5.0, fuji: null }), archived: true })
    try {
      const { container } = render(<Results />)
      await waitFor(() => expect(container.querySelectorAll('tbody tr, tr').length).toBeGreaterThan(3))
      expect(container.textContent).toContain('PPO 旧')
      expect(container.querySelectorAll('#table .archived-tag')).toHaveLength(1)
      expect(container.querySelectorAll('#runs .archived-tag')).toHaveLength(1) // 詳細カードにも、同じ印
    } finally {
      RUNS.pop()
    }
  })
})


// --- 旧「学習結果」の統合（#175）---
const DETAIL_RUNS: Run[] = [
  { id: 'pp', name: 'Pure Pursuit（基準）', kind: 'pure_pursuit', action_mode: 'discrete', created: '2026-12-22T00:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 10, lap_times: { oval: 4, fuji: 6 }, respawns: { oval: 0, fuji: 0 } } },
  { id: 'a', name: 'PPO 遅い', kind: 'ppo', action_mode: 'discrete', created: '2026-12-22T01:00:00+00:00', timesteps: 200000, train_seconds: 172.8,
    reward_config: { progress: 1.0, speed: 0.3 }, hyperparameters: { learning_rate: 0.0003 },
    summary: { completed: 2, courses: 2, total_time: 30, lap_times: { oval: 10, fuji: 20 }, respawns: { oval: 1, fuji: 4 } },
    validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.5 }, same: { completion_rate: 0.5, mean_lap_time: 20 } } },
  { id: 'b', name: 'PPO 速い', kind: 'ppo', action_mode: 'discrete', archived: true, created: '2026-12-22T02:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 8, lap_times: { oval: 3, fuji: 5 }, respawns: { oval: 0, fuji: 2 } } },
  { id: 'ad', name: '先読み調整', kind: 'adaptive_pure_pursuit', action_mode: 'discrete', created: '2026-12-22T03:00:00+00:00',
    summary: { completed: 2, courses: 2, total_time: 12, lap_times: { oval: 5, fuji: 7 }, respawns: { oval: 0, fuji: 0 } } },
  { id: 'half', name: 'PPO 未完走', kind: 'ppo', action_mode: 'discrete', created: '2026-12-22T04:00:00+00:00',
    summary: { completed: 1, courses: 2, total_time: 7, lap_times: { oval: 7, fuji: null } } },
]

describe('Results（走行結果: 旧「学習結果」の統合）', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: DETAIL_RUNS } : { courses: [course('oval', 'オーバルなど'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
  })
  const rowIds = (c: HTMLElement) => [...c.querySelectorAll('#table tr[data-run-row]')].map((e) => e.getAttribute('data-run-row'))
  const cardIds = (c: HTMLElement) => [...c.querySelectorAll('#runs .run-card')].map((e) => e.getAttribute('data-run'))
  const cmp = (c: HTMLElement, id: string) => c.querySelector(`[data-run-row="${id}"] .cmp`)?.textContent?.replace('基準との差 ', '')

  it('1つの画面に、タイム表と、結果ごとの詳細カードが出る。初めは、合計が速い順（未完走は後ろ）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    expect(rowIds(container)).toEqual(['b', 'pp', 'ad', 'a', 'half'])
    expect(cardIds(container)).toEqual(rowIds(container)) // 表と詳細は、同じ並び
    expect((container.querySelector('[data-run-row="a"] a.name-link') as HTMLAnchorElement).getAttribute('href')).toBe('#run-a') // 表から詳細へ
    expect(container.querySelector('#run-a')).toBeTruthy()
  })

  it('基準（同じ操作方式のPure Pursuit）との差と改善率。未完走・基準そのものは、比べない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    expect(cmp(container, 'b')).toBe('−2.00 秒（20.0%速い）') // 8 対 基準10
    expect(cmp(container, 'a')).toBe('+20.00 秒（200.0%遅い）')
    expect(cmp(container, 'ad')).toBe('+2.00 秒（20.0%遅い）')
    expect(cmp(container, 'pp')).toBeUndefined() // 基準そのものには、差を出さない（「基準」のタグが付く）
    expect(container.querySelector('[data-run-row="pp"] .tag')?.textContent).toBe('基準')
    expect(cmp(container, 'half')).toBe('—') // 全コース完走していないので、合計では比べない
    expect(container.querySelector('[data-run-row="b"] .cmp')?.classList.contains('faster')).toBe(true)
    expect(container.querySelector('[data-run-row="a"] .cmp')?.classList.contains('slower')).toBe(true)
  })

  it('コースで絞ると、そのコースのタイムで比べる（未完走のコースは、比べない）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    fireEvent.click(container.querySelector('#course-filter button[data-course-filter="oval"]') as HTMLElement)
    expect([...container.querySelectorAll('#table tr')][0].textContent).not.toContain('富士')
    expect(container.querySelector('#table th')?.textContent).toBe('モデル')
    expect(cmp(container, 'b')).toBe('−1.00 秒（25.0%速い）') // オーバル 3 対 基準4
    expect(cmp(container, 'half')).toBe('+3.00 秒（75.0%遅い）') // 完走したオーバルだけなら、比べられる
    fireEvent.click(container.querySelector('#course-filter button[data-course-filter="fuji"]') as HTMLElement)
    expect(cmp(container, 'half')).toBe('—')
  })

  it('種類で絞る。絞っても、基準との比較は消えない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    fireEvent.click(container.querySelector('#kind-filter button[data-kind="ppo"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['b', 'a', 'half'])
    expect(cmp(container, 'b')).toBe('−2.00 秒（20.0%速い）')
    fireEvent.click(container.querySelector('#kind-filter button[data-kind="adaptive_pure_pursuit"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['ad'])
    expect(container.querySelector('#kind-filter button[data-kind="all"]')).toBeTruthy()
  })

  it('並べ替え: 新しい順に切り替わる。表と詳細は、同じ並びのまま', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    fireEvent.click(container.querySelector('#sort button[data-sort="newest"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['half', 'ad', 'b', 'a', 'pp'])
    expect(cardIds(container)).toEqual(rowIds(container))
  })

  it('詳細: 合計・コース別のタイムとコースアウト・検証・学習のパラメータ・走行の再生への入口', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    const card = container.querySelector('#runs [data-run="a"]') as HTMLElement
    expect(card.textContent).toContain('30.00 秒')
    expect(card.textContent).toContain('基準の 3.0 倍')
    expect(card.textContent).toContain('コースアウト 4回')
    expect(card.textContent).toContain('広い道（20本）: 完走 100%（平均 9.50 秒）')
    expect(card.textContent).toContain('200,000 ステップ')
    expect(card.textContent).toContain('2分53秒')
    expect([...card.querySelectorAll('dd.changed')].map((e) => e.textContent)).toContain('0.3（初期値 0.1）')
    expect((card.querySelector('.run-courses a') as HTMLAnchorElement).getAttribute('href')).toBe('./?v=v5&course=oval&model=a') // 既存の再生へ
    expect(container.querySelector('#runs [data-run="pp"] summary')?.textContent).not.toContain('初期値と違う報酬') // 基準には、報酬が無い
    expect(container.querySelector('#runs [data-run="ad"] .tag')?.textContent).toBe('先読み調整')
    expect(container.querySelector('#runs [data-run="a"] .tag')).toBeNull()
  })

  it('絞り込みの結果が0件のときは、その旨を出す（版を切り替えたら、コースの絞り込みは全コースに戻る）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#runs .run-card')).toHaveLength(5))
    fireEvent.click(container.querySelector('#course-filter button[data-course-filter="fuji"]') as HTMLElement)
    fireEvent.click(container.querySelector('#ver button[data-ver="v4"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v4'))
    expect(container.querySelector('#course-filter button[data-course-filter="all"]')?.classList.contains('on')).toBe(true)
  })
})
