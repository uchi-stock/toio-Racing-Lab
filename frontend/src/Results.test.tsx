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
    const body = url.includes('index_') ? { runs: RUNS } : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Results（走行履歴: タイム表の部分）', () => {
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

  it('過去コース（v5）でも、版のボタンは最下部に並び、アーカイブ欄は無い（#439）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr')).toHaveLength(3))
    expect([...container.querySelectorAll('#ver button')].map((b) => b.getAttribute('data-ver'))).toEqual(['v8', 'v7', 'v6', 'v5', 'v4', 'v3', 'v2', 'v1'])
    expect(container.querySelector('#archive-link, #main-link')).toBeNull()
    const table = container.querySelector('#table') as HTMLElement
    expect(table.compareDocumentPosition(container.querySelector('#ver') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy() // ボタンは表より下（最下部）
  })

  it('走行履歴はv8とコース集の統合表で、最下部に版のボタンがあり、アーカイブ欄は無い（#431・#439）。❓はタイトルの右隣（#432）', async () => {
    history.replaceState(null, '', '/results.html')
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const isK1 = url.includes('_k1')
      const courses = isK1 ? [course('suzuka-south', '鈴鹿南コース'), course('fuji', '富士スピードウェイ')] : [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')]
      const runs = isK1
        ? [run('pp', 'Pure Pursuit', { 'suzuka-south': 4.0, fuji: 3.65 }), run('ppo', 'PPO A', { 'suzuka-south': 5.0, fuji: null })]
        : RUNS
      const body = url.includes('index_') ? { runs } : { courses, vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(2))
    expect(container.querySelector('#ver button[data-ver="v8"]')?.classList.contains('on')).toBe(true) // 版のボタンは最下部（#439）
    const heads = [...container.querySelectorAll('#table th')].map((e) => e.textContent?.replace(/ [▲▼]$/, ''))
    expect(heads).toEqual(['モデル', 'オーバル', '富士スピードウェイ', '鈴鹿南コース', '合計', '日時']) // 全パターンを1つの表に
    expect(container.querySelector('#archive-link')).toBeNull() // アーカイブ欄は削除（#439）
    expect(container.querySelector('nav.tabs a[href="results.html"]')).toBeNull() // 走行履歴はトップのタブから外した（#462）
    const title = container.querySelector('.results-title') as HTMLElement
    expect(title.querySelector('h2')?.textContent).toContain('走行履歴')
    expect(title.querySelector('#help')).not.toBeNull() // ❓はタイトルの右隣
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_v8.json?build='))
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_k1.json?build='))
  })

  it('その版で計測していない結果は、「未完走」ではなく「未計測」と出し、計測した結果の後ろに並べる。詳細にも「未計測」と出す（#339）', async () => {
    const none = { ...run('ai', '未計測のAI', {}), unmeasured: true, summary: { completed: 0, courses: 2, total_time: null, lap_times: {}, respawns: {} } }
    RUNS.unshift(none)
    try {
      const { container } = render(<Results />)
      await waitFor(() => expect(container.querySelectorAll('#table tr')).toHaveLength(4))
      expect(container.querySelector('#table tr[data-run-row]')?.getAttribute('data-run-row')).toBe('pp')
      const cells = [...(container.querySelector('#table tr[data-run-row="ai"]') as HTMLElement).querySelectorAll('td')].map((c) => c.textContent)
      expect(cells.slice(1, 4)).toEqual(['未計測', '未計測', '未計測'])
      expect(container.querySelector('#table tr[data-run-row="ai"] .fail'), '未完走の赤にしない').toBeNull()
      fireEvent.click(container.querySelector('a[data-open-run="ai"]') as HTMLElement)
      expect(container.querySelector('.sheet .run-total')?.textContent).toContain('未計測')
      expect(container.querySelector('.sheet .run-courses')?.textContent).not.toContain('未完走')
    } finally {
      RUNS.shift()
    }
  })

  it('版を切り替えると、アドレスが変わる。説明は、画面の上には出さず、❓のモーダルに、その版のものが出る（#225）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr')).toHaveLength(3))
    fireEvent.click(container.querySelector('#ver button[data-ver="v2"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v2'))
    expect(container.querySelector('#ver button[data-ver="v2"]')?.classList.contains('on')).toBe(true)
    expect(container.querySelector('#verinfo')).toBeNull() // 説明の文章は、画面の上に常には出さない
    expect(container.querySelector('#howto')).toBeNull()
    expect(container.textContent).not.toContain('公式プレイマットに収まる大きさ')
    fireEvent.click(container.querySelector('#help') as HTMLElement)
    expect(container.querySelector('.sheet #help-version')?.textContent).toBe('この版（v2）のコース')
    expect(container.querySelector('.sheet .verinfo-text')?.textContent).toContain('公式プレイマットに収まる大きさ')
  })

  it('❓で説明が開く（見かた・この版のコース）。✕・外側のタップ・Escで閉じ、閉じたら❓へフォーカスが戻る。版を変えて開き直すと、その版の説明', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr')).toHaveLength(3))
    const help = container.querySelector('#help') as HTMLButtonElement
    expect(help.getAttribute('aria-label')).toBe('走行履歴の説明を開く')
    expect(container.querySelector('.sheet')).toBeNull()
    fireEvent.click(help)
    const sheet = container.querySelector('.sheet') as HTMLElement
    expect(sheet.querySelector('h2')?.textContent).toBe('走行履歴の見かた')
    expect(sheet.textContent).toContain('見出し（モデル・各コース・合計・日時）をタップすると')
    expect(sheet.textContent).toContain('詳細の「基準との差」')
    expect(sheet.querySelector('.verinfo-text')?.textContent).toContain('オーバル')
    expect(location.search).toBe('?v=v5') // 説明は、アドレスに入れない
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(container.querySelector('.sheet')).toBeNull())
    expect(document.activeElement).toBe(help) // 閉じたら、❓へ戻る
    fireEvent.click(help)
    fireEvent.click(container.querySelector('.sheet-close') as HTMLElement)
    await waitFor(() => expect(container.querySelector('.sheet')).toBeNull())
    fireEvent.click(help)
    fireEvent.click(container.querySelector('.sheet-backdrop') as HTMLElement)
    await waitFor(() => expect(container.querySelector('.sheet')).toBeNull())
    fireEvent.click(container.querySelector('#ver button[data-ver="v3"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v3'))
    fireEvent.click(help)
    expect(container.querySelector('.sheet .verinfo-text')?.textContent).toContain('ランダムに作った5コース')
  })

  it('読み込めないときは、メッセージを出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response))
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelector('#msg')?.textContent).toContain('読み込めませんでした'))
  })

  it('アーカイブのモデルも、タイム表には残るが、表記は出ない（#126・#472）', async () => {
    RUNS.push({ ...run('old', 'PPO 旧', { oval: 5.0, fuji: null }), archived: true })
    try {
      const { container } = render(<Results />)
      await waitFor(() => expect(container.querySelectorAll('tbody tr, tr').length).toBeGreaterThan(3))
      expect(container.textContent).toContain('PPO 旧')
      expect(container.querySelectorAll('#table .archived-tag')).toHaveLength(0) // アーカイブの表記は削除（#472）
      expect(container.querySelector('.sheet')).toBeNull() // 詳細は、タップするまで出ない
      fireEvent.click(container.querySelector('[data-run-row="old"] a.name-link') as HTMLElement)
      expect(container.querySelectorAll('.sheet .archived-tag')).toHaveLength(0) // 詳細にも出さない（#472）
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

describe('Results（走行履歴: 旧「学習結果」の統合）', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: DETAIL_RUNS } : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
  })
  const rowIds = (c: HTMLElement) => [...c.querySelectorAll('#table tr[data-run-row]')].map((e) => e.getAttribute('data-run-row'))
  const openDetail = (c: HTMLElement, id: string) => fireEvent.click(c.querySelector(`[data-run-row="${id}"] a.name-link`) as HTMLElement)
  const modal = (c: HTMLElement) => c.querySelector('.sheet') as HTMLElement | null
  // 「基準との差」は、表ではなく、詳細のモーダルにだけ出る（#234）
  const cmpEl = (c: HTMLElement, id: string) => { openDetail(c, id); return modal(c)?.querySelector('.cmp') ?? null }
  const cmp = (c: HTMLElement, id: string) => cmpEl(c, id)?.textContent?.replace('基準との差 ', '')

  it('タイム表だけが出る（詳細の一覧は無い）。初めは、合計が速い順（未完走は後ろ）。名前のリンクは、開く詳細を指す', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(rowIds(container)).toEqual(['b', 'pp', 'ad', 'a', 'half'])
    expect((container.querySelector('[data-run-row="a"] a.name-link') as HTMLAnchorElement).getAttribute('href')).toBe('?v=v5&run=a') // 共有・別タブでも開ける
    expect(container.querySelector('#runs')).toBeNull() // 表の下の「詳細」の一覧は、無い（#227）
    expect(modal(container)).toBeNull()
  })

  it('基準（同じ操作方式のPure Pursuit）との差と改善率。未完走・基準そのものは、比べない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(container.querySelector('#table .cmp')).toBeNull() // 表には、差の行が無い
    expect(cmp(container, 'b')).toBe('−2.00 秒（20.0%速い）') // 8 対 基準10
    expect(cmp(container, 'a')).toBe('+20.00 秒（200.0%遅い）')
    expect(cmp(container, 'ad')).toBe('+2.00 秒（20.0%遅い）')
    expect(cmp(container, 'pp')).toBeUndefined() // 基準そのものには、差を出さない（「基準」のタグが付く）
    expect(container.querySelector('[data-run-row="pp"] .tag')?.textContent).toBe('基準')
    expect(modal(container)?.querySelector('.tag')?.textContent).toBe('基準')
    expect(cmp(container, 'half')).toBe('—') // 全コース完走していないので、合計では比べない
    expect(cmpEl(container, 'b')?.classList.contains('faster')).toBe(true)
    expect(cmpEl(container, 'a')?.classList.contains('slower')).toBe(true)
  })

  it('モーダルに、「この設定で学習する」がある（学習したモデルだけ）。押すと、結果のidと版を渡して、学習画面へ移る', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    openDetail(container, 'a')
    const link = container.querySelector('.sheet a#train-from') as HTMLAnchorElement
    expect(link.textContent).toBe('この設定で学習する')
    expect(link.getAttribute('href')).toBe('train.html?from=a&v=v5')
    openDetail(container, 'pp') // 基準・先読み調整は、学習したモデルではない
    expect(container.querySelector('#train-from')).toBeNull()
    openDetail(container, 'ad')
    expect(container.querySelector('#train-from')).toBeNull()
  })

  it('コースの選択ボタンは無く、常に、全てのコースと合計の列が出る（基準との差は、合計で比べる）', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(container.querySelector('#course-filter')).toBeNull()
    expect(container.querySelector('#sort')).toBeNull() // 表の上の並べ替えボタンも無い（見出しで並べ替える）
    const heads = [...container.querySelectorAll('#table th')].map((e) => e.textContent?.replace(/ [▲▼]$/, ''))
    expect(heads).toEqual(['モデル', 'オーバル', '富士スピードウェイ', '合計', '日時'])
    expect(cmp(container, 'half')).toBe('—') // 全コースを完走していないので、比べない
  })

  it('種類で絞る。絞っても、基準との比較は消えない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    fireEvent.click(container.querySelector('#kind-filter button[data-kind="ppo"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['b', 'a', 'half'])
    expect(cmp(container, 'b')).toBe('−2.00 秒（20.0%速い）')
    fireEvent.click(container.querySelector('#kind-filter button[data-kind="adaptive_pure_pursuit"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['ad'])
    expect(container.querySelector('#kind-filter button[data-kind="all"]')).toBeTruthy()
  })

  const head = (c: HTMLElement, col: string) => c.querySelector(`#table th button[data-sort-col="${col}"]`) as HTMLElement
  const ariaSort = (c: HTMLElement, col: string) => head(c, col).closest('th')?.getAttribute('aria-sort')

  it('見出しのタップで並べ替わる。同じ見出しをもう一度で、向きが逆。タイムが無いものは、向きに関わらず末尾。表と詳細は、同じ並び', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(ariaSort(container, 'total')).toBe('ascending') // 初めは、合計が速い順
    expect(head(container, 'total').textContent).toContain('▲')
    fireEvent.click(head(container, 'oval'))
    expect(rowIds(container)).toEqual(['b', 'pp', 'ad', 'half', 'a'])
    expect(ariaSort(container, 'oval')).toBe('ascending')
    expect(ariaSort(container, 'total')).toBe('none')
    expect(location.search).toBe('?v=v5&sort=oval&dir=asc')
    fireEvent.click(head(container, 'oval'))
    expect(rowIds(container)).toEqual(['a', 'half', 'ad', 'pp', 'b'])
    expect(head(container, 'oval').textContent).toContain('▼')
    fireEvent.click(head(container, 'fuji')) // 富士の昇順。富士を完走していない half は、末尾
    expect(rowIds(container)).toEqual(['b', 'pp', 'ad', 'a', 'half'])
    fireEvent.click(head(container, 'fuji')) // 降順でも、half は末尾
    expect(rowIds(container)).toEqual(['a', 'ad', 'pp', 'b', 'half'])
  })

  it('モデル（名前）の見出しで、名前順に並ぶ', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    fireEvent.click(head(container, 'name'))
    const names = [...container.querySelectorAll('#table tr[data-run-row] a.name-link')].map((e) => e.textContent ?? '')
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y, 'ja')))
    expect(location.search).toBe('?v=v5&sort=name&dir=asc')
  })

  it('アドレスの ?sort=&dir= で、並べ替えが復元される。版を切り替えても残り、存在しない列は、既定に戻る', async () => {
    history.replaceState(null, '', '/results.html?v=v5&sort=fuji&dir=desc')
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(rowIds(container)).toEqual(['a', 'ad', 'pp', 'b', 'half'])
    expect(ariaSort(container, 'fuji')).toBe('descending')
    fireEvent.click(container.querySelector('#ver button[data-ver="v4"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v4&sort=fuji&dir=desc'))
    cleanup()
    history.replaceState(null, '', '/results.html?v=v5&sort=zzz&dir=desc')
    const again = render(<Results />)
    await waitFor(() => expect(again.container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(rowIds(again.container)).toEqual(['b', 'pp', 'ad', 'a', 'half'])
    expect(ariaSort(again.container, 'total')).toBe('ascending')
  })

  it('詳細: 合計・コース別のタイムとコースアウト・検証・学習のパラメータ・走行の再生への入口', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    openDetail(container, 'a')
    expect(modal(container)?.getAttribute('aria-label') ?? modal(container)?.querySelector('h2')?.textContent).toBe('PPO 遅い')
    const card = modal(container)?.querySelector('[data-run="a"]') as HTMLElement
    expect(card.textContent).toContain('30.00 秒')
    expect(card.textContent).toContain('基準の 3.0 倍')
    expect(card.textContent).toContain('コースアウト 4回')
    expect(card.textContent).toContain('広い道（20本）: 完走 100%（平均 9.50 秒）')
    expect(card.textContent).toContain('200,000 ステップ')
    expect(card.textContent).toContain('2分53秒')
    expect([...card.querySelectorAll('dd.changed')].map((e) => e.textContent)).toContain('0.3（初期値 0.1）')
    expect((card.querySelector('.run-courses a') as HTMLAnchorElement).getAttribute('href')).toBe('./?v=v5&course=oval&model=a') // 既存の再生へ
    expect(card.querySelector('.tag')).toBeNull()
    openDetail(container, 'pp')
    expect(modal(container)?.querySelector('summary')?.textContent).not.toContain('初期値と違う報酬') // 基準には、報酬が無い
    openDetail(container, 'ad')
    expect(modal(container)?.querySelector('.tag')?.textContent).toBe('先読み調整')
  })

  it('名前をタップすると、詳細がモーダルで開く。アドレスに run= が入り、ブラウザの「戻る」で閉じる。表の位置は、そのまま', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(modal(container)).toBeNull()
    openDetail(container, 'a')
    expect(modal(container)).toBeTruthy()
    expect(location.search).toBe('?v=v5&run=a')
    expect(rowIds(container)).toEqual(['b', 'pp', 'ad', 'a', 'half']) // 後ろの表は、そのまま
    history.back()
    await waitFor(() => expect(modal(container)).toBeNull())
    expect(location.search).toBe('?v=v5')
  })

  it('履歴: 一覧から開いて閉じるときは、足した履歴を戻す（history.back）。共有されたアドレスで開いたときは、戻さない（#248）', async () => {
    const back = vi.spyOn(history, 'back')
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    openDetail(container, 'a') // 履歴を1つ足して開く
    fireEvent.click(container.querySelector('.sheet-close') as HTMLElement)
    await waitFor(() => expect(modal(container)).toBeNull())
    expect(back).toHaveBeenCalledTimes(1) // 足した分を戻すので、「戻る」が余計に残らない
    cleanup()
    back.mockClear()
    history.replaceState(null, '', '/results.html?v=v5&run=ad') // 共有されたアドレス（履歴は足していない）
    const shared = render(<Results />)
    await waitFor(() => expect(modal(shared.container)).toBeTruthy())
    fireEvent.click(shared.container.querySelector('.sheet-close') as HTMLElement)
    await waitFor(() => expect(modal(shared.container)).toBeNull())
    expect(back).not.toHaveBeenCalled() // 戻すと、画面の外へ出てしまう
    back.mockRestore()
  })

  it('閉じるボタン・Escキーでも閉じる。並べ替えは、開いている間も、アドレスに残る', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    openDetail(container, 'b')
    fireEvent.click(container.querySelector('.sheet-close') as HTMLElement)
    await waitFor(() => expect(modal(container)).toBeNull())
    fireEvent.click(head(container, 'oval'))
    openDetail(container, 'pp')
    expect(location.search).toBe('?v=v5&sort=oval&dir=asc&run=pp')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(modal(container)).toBeNull())
    expect(location.search).toBe('?v=v5&sort=oval&dir=asc')
  })

  it('共有されたアドレス（?run=）で開くと、その詳細が開いた状態。閉じても、画面を離れない。無効なidは、開かない', async () => {
    history.replaceState(null, '', '/results.html?v=v5&run=ad')
    const { container } = render(<Results />)
    await waitFor(() => expect(modal(container)).toBeTruthy())
    expect(modal(container)?.querySelector('h2')?.textContent).toBe('先読み調整')
    fireEvent.click(container.querySelector('.sheet-close') as HTMLElement)
    await waitFor(() => expect(modal(container)).toBeNull())
    expect(location.search).toBe('?v=v5')
    expect(location.pathname).toBe('/results.html')
    cleanup()
    history.replaceState(null, '', '/results.html?v=v5&run=zzz')
    const again = render(<Results />)
    await waitFor(() => expect(again.container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    expect(modal(again.container)).toBeNull()
  })

  it('前へ・次へで、表の並びのまま、続けて詳細を見られる。端では、押せない', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(5))
    openDetail(container, 'b') // 表の先頭
    expect((container.querySelector('#run-prev') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(container.querySelector('#run-next') as HTMLElement)
    expect(modal(container)?.querySelector('h2')?.textContent).toBe('Pure Pursuit（基準）')
    expect(location.search).toBe('?v=v5&run=pp')
    fireEvent.click(container.querySelector('#run-prev') as HTMLElement)
    expect(modal(container)?.querySelector('h2')?.textContent).toBe('PPO 速い')
    cleanup()
    history.replaceState(null, '', '/results.html?v=v5&run=half') // 表の最後
    const last = render(<Results />)
    await waitFor(() => expect(modal(last.container)).toBeTruthy())
    expect((last.container.querySelector('#run-next') as HTMLButtonElement).disabled).toBe(true)
  })
})

// --- 表示は上位10件・日時列と最新順（#341）---
describe('Results（上位10件と日時。#341）', () => {
  // 合計が遅い順に並べた12件。速いものほど新しい（日時順と合計順で、上位が入れ替わる）
  const MANY: Run[] = Array.from({ length: 12 }, (_, i) => ({
    id: `r${i}`, name: `モデル${i}`, kind: 'ppo',
    created: `2026-12-${String(10 + i).padStart(2, '0')}T00:00:00+00:00`,
    summary: { completed: 2, courses: 2, total_time: 30 - i, lap_times: { oval: 15 - i / 2, fuji: 15 - i / 2 } },
  }))
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: MANY } : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
  })
  const rowIds = (c: HTMLElement) => [...c.querySelectorAll('#table tr[data-run-row]')].map((e) => e.getAttribute('data-run-row'))

  it('全量から並べ替えて、上位10件だけを出す。件数と日時列が出る', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10))
    expect(rowIds(container)).toEqual(['r11', 'r10', 'r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2']) // 合計が速い順の上位10件
    expect(container.querySelector('#shown-count')?.textContent).toBe('全12件中、上位10件を表示')
    expect([...container.querySelectorAll('[data-run-row="r11"] .created-line')].map((e) => e.textContent)).toEqual(['12-21', '09:00']) // 日付と時刻で改行（日本時間。#450）
  })

  it('日時の見出しを押すと、最新順になる。もう一度押すと古い順。どちらも全量から上位10件', async () => {
    const { container } = render(<Results />)
    await waitFor(() => expect(container.querySelectorAll('#table tr[data-run-row]')).toHaveLength(10))
    fireEvent.click(container.querySelector('#table th button[data-sort-col="created"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['r11', 'r10', 'r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2']) // 最新順
    expect(location.search).toBe('?v=v5&sort=created&dir=desc')
    fireEvent.click(container.querySelector('#table th button[data-sort-col="created"]') as HTMLElement)
    expect(rowIds(container)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9']) // 古い順（非表示だった古い分が入る）
    expect(location.search).toBe('?v=v5&sort=created&dir=asc')
  })
})
