import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Preview, { pickDefaultRun } from './Preview'
import type { Run } from './lib/types'

const frames = Array.from({ length: 21 }, (_, i) => [i * 5, 0, 0])
const lap = { completed: true, lap_time: 1.0, frames }
const course = (id: string, label: string) => ({
  id, label, width: 20, length: 300, min_radius_ratio: 1.2, note: `${label}の説明`,
  centerline: [[0, 0], [100, 0], [100, 40], [0, 40]],
})
// 現在の版は、コースごとのタイムから合計を数える（#632）。完走した本数に、合計を割り振る
const lapTimes = (completed: number, total: number | null) => (total == null ? {}
  : Object.fromEntries(['fuji', 'suzuka-south', 'suzuka-circuit'].map((id, i) => [id, i < completed ? total / completed : null])))
const run = (id: string, name: string, kind: string, completed: number, total: number | null): Run => ({
  id, name, kind, created: '2026-12-22T00:00:00+00:00', summary: { completed, total_time: total, lap_times: lapTimes(completed, total) },
  timesteps: 1000, train_seconds: 5, seed: 1, action_mode: 'continuous', reaction: 'none',
})

const index = {
  runs: [
    run('pure-pursuit', 'Pure Pursuit（基準）', 'pure-pursuit', 3, 10),
    run('ppo-a', 'PPO A', 'ppo', 2, 8),
    run('ppo-b', 'PPO B', 'ppo', 3, 12),
  ],
}
const bench = { courses: [course('oval', 'オーバル（易しい）'), course('fuji', '富士スピードウェイ（標準）')], vehicle: { body: 23 } }
const collectionBench = { courses: [course('suzuka-south', '鈴鹿南コース'), course('suzuka-circuit', '鈴鹿サーキット')], vehicle: { body: 23 } }
const archiveBench = { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ'), course('driving-school', '教習所')], vehicle: { body: 23 } }

function mockFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let body: unknown = { dt: 0.05, laps: { oval: lap, fuji: lap, 'suzuka-south': lap, 'suzuka-circuit': lap } }
    if (url.includes('index_')) body = index
    else if (url.includes('benchmark_k2')) body = collectionBench
    else if (url.includes('benchmark_')) body = bench
    return { ok: true, status: 200, json: async () => body } as Response
  }))
}

beforeEach(() => {
  mockFetch()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // jsdomには、描画が無い
  history.replaceState(null, '', '/')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('pickDefaultRun', () => {
  it('完走が多く、合計タイムが短いAIを、最初に見せる', () => {
    expect(pickDefaultRun(index.runs).id).toBe('ppo-b') // 完走3 > 完走2（合計が短くても）
  })
  it('PPOが無いときは、先頭', () => {
    expect(pickDefaultRun([index.runs[0]]).id).toBe('pure-pursuit')
  })
  it('未計測のAIしか無い版（#339）では、計測した結果のうち、メインのもの', () => {
    const ai = { ...run('ai', 'AI', 'ppo', 0, null), unmeasured: true, archived: true }
    const old = { ...run('old', '古い基準', 'pure_pursuit', 3, 9), archived: true }
    expect(pickDefaultRun([ai, old, index.runs[0]]).id).toBe('pure-pursuit')
  })
})

describe('Preview', () => {
  it('コースとモデルを、別々に選べ、選択がアドレスに反映される', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/?v=v5&course=fuji&model=pure-pursuit')
    // コース別タイムが無いデータ（合計を添える）にする
    const plain = { runs: index.runs.map((r) => ({ ...r, summary: { ...r.summary, lap_times: undefined } })) }
    const base = vi.mocked(fetch).getMockImplementation() as (url: string) => Promise<Response>
    vi.mocked(fetch).mockImplementation((url) => (String(url).includes('index_')
      ? Promise.resolve({ ok: true, status: 200, json: async () => plain } as Response)
      : base(String(url))))
    render(<Preview />)
    await waitFor(() => expect(document.querySelectorAll('#courses button')).toHaveLength(2))
    expect(document.querySelector('#model [aria-checked="true"]')?.getAttribute('data-run')).toBe('pure-pursuit')
    // モデルボタンに成績を添える（#493。コース別タイムが無いデータでは合計）
    expect(document.querySelector('#model [data-run="ppo-b"] .run-meta')?.textContent).toBe('合計 12.0秒')
    expect(document.querySelector('#courses button.on')?.getAttribute('data-id')).toBe('fuji')
    await waitFor(() => expect(location.search).toContain('course=fuji'))

    await user.click(document.querySelector('#courses button[data-id="oval"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v5&course=oval&model=pure-pursuit'))

    await user.click(document.querySelector('#model [data-run="ppo-a"]') as HTMLElement)
    await waitFor(() => expect(location.search).toBe('?v=v5&course=oval&model=ppo-a'))
  })

  it('選び直したら、走行の読み込みを待たずに、アドレスが変わる（直後の共有が、前の選択にならない。#681）', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/?v=v5&course=fuji&model=pure-pursuit')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#model [data-run="ppo-a"]')).not.toBeNull())
    vi.mocked(fetch).mockImplementation(() => new Promise<Response>(() => {})) // 走行の読み込みが、終わらない
    await user.click(document.querySelector('#model [data-run="ppo-a"]') as HTMLElement)
    expect(location.search).toBe('?v=v5&course=fuji&model=ppo-a')
  })

  it('アドレスの指定が無いときは、最初のコースと、完走の多いAIを選ぶ', async () => {
    render(<Preview />)
    // オーバルはアーカイブへ移したため、既定のコースは富士（#452）
    await waitFor(() => expect(location.search).toBe('?v=v9&course=fuji&model=ppo-b'))
    // 最速AIがすでにメインのボタンにあるときは、AI最速ボタンを重ねない（#438）
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_k2.json?build=')))
    expect(document.querySelector('#fastest-ai')).toBeNull()
  })

  it('コースとモデルの情報は、別画面へのリンクにする。選択を引き継ぐ。バージョンと更新日時（日本時間）を出す', async () => {
    history.replaceState(null, '', '/?v=v5&course=fuji&model=pure-pursuit')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#courses button.on')?.getAttribute('data-id')).toBe('fuji'))
    expect(document.querySelector('#info')).toBeNull() // 情報は、プレビューの下に出さない
    await waitFor(() => expect(document.querySelector('#info-link')?.getAttribute('href')).toBe('info.html?v=v5&course=fuji&model=pure-pursuit'))
    const version = document.querySelector('#version')?.textContent ?? ''
    expect(version).toMatch(/^バージョン \S+ ／ 更新 \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(JST\)$/)
  })

  it('アーカイブ（コース集。?v=k2）を開ける。固定コースとの行き来のリンクが、コース選択のすぐ下にある（#63・#333）', async () => {
    history.replaceState(null, '', '/?v=k2')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#collection-link')?.getAttribute('href')).toBe('?v=v9'))
    expect(document.querySelector('#collection-link')?.textContent).toContain('固定コース')
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_v7.json?build='))
    await waitFor(() => expect(document.querySelector('#verinfo')?.textContent).toContain('以前の標準のコース'))
    cleanup()
    history.replaceState(null, '', '/')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#collection-link')?.getAttribute('href')).toBe('?v=k2'))
    expect(document.querySelector('#collection-link')?.textContent).toContain('アーカイブ')
    expect(document.querySelector('#courses')?.nextElementSibling?.id).toBe('collection-link')
  })

  it.each(['k2', 'v7'])('アーカイブ（?v=%s）は、オーバルと教習所だけ。結果の一覧・走行・コースの情報は、v7のデータを読む（#333・#688）', async (v) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { oval: lap, 'driving-school': { ...lap, lap_time: 7.5 } } }
      if (url.includes('index_')) body = index
      else if (url.includes('benchmark_v7')) body = archiveBench
      else if (url.includes('benchmark_')) body = bench
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', `/?v=${v}`)
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toBe('PPO B ／ オーバル: 1.00 秒'))
    const ids = [...document.querySelectorAll('#courses button')].map((b) => b.getAttribute('data-id'))
    expect(ids, '富士とコース集のコースは、並ばない').toEqual(['oval', 'driving-school'])
    expect(document.querySelector('#collection-link')?.getAttribute('href')).toBe('?v=v9')

    await userEvent.click(document.querySelector('#courses button[data-id="driving-school"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toBe('PPO B ／ 教習所: 7.50 秒'))
    for (const file of ['index_v7.json', 'benchmark_v7.json', 'ppo-b/laps_v7.json']) {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining(`results/${file}?build=`))
    }
    expect(location.search, '開き直すと、アーカイブの教習所に戻る').toBe(`?v=${v}&course=driving-school&model=ppo-b`)
    expect(document.querySelector('#info-link')?.getAttribute('href')).toBe('info.html?v=v7&course=driving-school&model=ppo-b')
    expect(document.querySelector('#verinfo')?.textContent).toContain('以前の標準のコース')
  })

  it('未計測のモデルは、走行を読みに行かず、「未計測」と出す。アーカイブに無いコースでは、これまでの走りへのリンクを出さない（#339・#688）', async () => {
    index.runs.push({ ...run('ppo-x', 'PPO X', 'ppo', 0, null), unmeasured: true, archived: true })
    try {
      history.replaceState(null, '', '/?v=v9&course=fuji&model=ppo-x')
      render(<Preview />)
      await waitFor(() => expect(document.querySelector('#unmeasured')).not.toBeNull())
      expect(document.querySelector('#sub')?.textContent).toBe('PPO X ／ 富士スピードウェイ（標準）: 未計測')
      expect(document.querySelector('#unmeasured a'), '富士は、アーカイブに無い').toBeNull()
      expect(document.querySelector('#model-archive, details.archive')).toBeNull() // アーカイブ（過去のモデル）のリンクは出さない（#462）
      expect(document.querySelector('#results-link')).toBeNull() // 走行履歴は下部タブにあるため、プレビュー中のリンクは出さない（#575）
      expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('laps_'))).toBe(false)
      expect(screen.queryByText('データを読み込めませんでした。')).toBeNull()
      await userEvent.click(document.querySelector('#model [data-run="ppo-b"]') as HTMLElement)
      await waitFor(() => expect(document.querySelector('#play')).not.toBeNull()) // 計測したモデルに変えると、再生できる
      expect(document.querySelector('#unmeasured')).toBeNull()
    } finally {
      index.runs.pop()
    }
  })

  it.each(['oval', 'driving-school'])('未計測のモデルで、アーカイブのコース（%s）では、これまでの走り（v7）へのリンクを出す（#339・#688）', async (id) => {
    index.runs.push({ ...run('ppo-x', 'PPO X', 'ppo', 0, null), unmeasured: true, archived: true })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: {} }
      if (url.includes('index_')) body = index
      else if (url.includes('benchmark_')) body = archiveBench
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    try {
      history.replaceState(null, '', `/?v=v5&course=${id}&model=ppo-x`)
      render(<Preview />)
      await waitFor(() => expect(document.querySelector('#unmeasured a')?.getAttribute('href')).toBe(`?v=v7&course=${id}&model=ppo-x`))
    } finally {
      index.runs.pop()
    }
  })

  it('そのコースだけ未計測のモデルは、「読み込み中」のままにせず、未計測と出す（コース集に後から足したコース）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { oval: lap } } // 富士の走行が無い
      if (url.includes('index_')) body = index
      else if (url.includes('benchmark_k2')) body = collectionBench
      else if (url.includes('benchmark_')) body = bench
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/?v=v5&course=fuji&model=ppo-a')
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#unmeasured')).not.toBeNull())
    expect(document.querySelector('#sub')?.textContent).toBe('PPO A ／ 富士スピードウェイ（標準）: 未計測')
    await userEvent.click(document.querySelector('#courses button[data-id="oval"]') as HTMLElement)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toContain('1.00 秒'))
    expect(document.querySelector('#unmeasured')).toBeNull()
  })

  it('v9でAIがボタンに出ないときは、モデル名のボタンを足す。押しても遷移せず、この画面で再生する（#438・#464）', async () => {
    const v9 = { runs: [
      run('pure-pursuit', 'Pure Pursuit（基準）', 'pure_pursuit', 3, 10),
      { ...run('ppo-fast', 'ppo-fast', 'ppo', 0, null), unmeasured: true, archived: true },
    ] }
    const k2 = { runs: [
      { ...run('ppo-slow', 'ppo-slow', 'ppo', 2, 30), summary: { completed: 2, total_time: 30, lap_times: { 'suzuka-south': 15, 'suzuka-circuit': 15 } } },
      { ...run('ppo-fast', 'ppo-fast', 'ppo', 2, 11), summary: { completed: 2, total_time: 11, lap_times: { 'suzuka-south': 5.5, 'suzuka-circuit': 5.5 } } },
    ] }
    const bench8 = { courses: [course('oval', 'オーバル'), course('suzuka-circuit', '鈴鹿サーキット')], vehicle: { body: 23 } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { oval: lap, 'suzuka-circuit': lap } }
      if (url.includes('index_k2')) body = k2
      else if (url.includes('index_')) body = v9
      else if (url.includes('benchmark_')) body = bench8
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    render(<Preview />)
    const btn = await waitFor(() => {
      const el = document.querySelector('#fastest-ai')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    expect(btn.querySelector('.model-name')?.textContent, 'ボタン名はモデル名').toBe('ppo-fast')
    expect(btn.querySelector('.run-meta')?.textContent, '成績も添える（#493。今のコースのタイム）').toBe('5.50秒')
    expect(btn.getAttribute('href'), 'アーカイブのコース画面へのリンクではない').toBeNull()
    expect(document.querySelector('#model [data-run="ppo-fast"]')).toBe(btn)
    await userEvent.click(btn)
    // 遷移せず（版はv9のまま）、プレビュー画面で計測済みコースの走行を再生する
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toBe('ppo-fast ／ 鈴鹿サーキット: 1.00 秒'))
    expect(location.search).toBe('?v=v9&course=suzuka-circuit&model=ppo-fast&fastest=1')
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/ppo-fast/laps_k2.json?build='))
    expect(document.querySelector('#play')).not.toBeNull()
    expect(btn.getAttribute('aria-checked')).toBe('true')
  })

  it('再生ボタンで、一時停止と再開ができる', async () => {
    const user = userEvent.setup()
    render(<Preview />)
    const play = await screen.findByRole('button', { name: /一時停止|再生/ })
    await waitFor(() => expect(play.textContent).toContain('一時停止')) // 読み込み後、自動で再生する
    await user.click(play)
    expect(play.textContent).toContain('再生')
    expect(play.textContent).not.toContain('一時停止')
  })

  it('モデル切替中は旧走行を再生せず、盤面に読み込み中と出す（#477）', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { oval: lap, fuji: lap, 'suzuka-south': lap, 'suzuka-circuit': lap } }
      if (url.includes('index_')) body = index
      else if (url.includes('benchmark_k2')) body = collectionBench
      else if (url.includes('benchmark_')) body = bench
      else if (url.includes('results/ppo-a/laps_')) await gate // 切替先の走行だけ、読み込みを止める
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toContain('PPO B'))
    expect(document.querySelector('#play')).not.toBeNull()

    await userEvent.click(document.querySelector('#model [data-run="ppo-a"]') as HTMLElement)
    // 旧走行（PPO B）の再生・再生位置は消え、読み込み中表示になる
    expect(document.querySelector('#play')).toBeNull()
    expect(document.querySelector('#seek')).toBeNull()
    expect(document.querySelector('.preview-loading')?.textContent).toContain('読み込み中…')
    expect(document.querySelector('#sub')?.textContent).toBe('読み込み中…')

    release()
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toContain('PPO A'))
    expect(document.querySelector('.preview-loading')).toBeNull()
    expect(document.querySelector('#play')).not.toBeNull()
  })

  it('走行の読み込みに失敗したら再試行でき、選択は保たれる（#477）', async () => {
    let lapAttempts = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { dt: 0.05, laps: { oval: lap, fuji: lap, 'suzuka-south': lap, 'suzuka-circuit': lap } }
      if (url.includes('index_')) body = index
      else if (url.includes('benchmark_k2')) body = collectionBench
      else if (url.includes('benchmark_')) body = bench
      else if (url.includes('results/ppo-a/laps_') && ++lapAttempts === 1) {
        return { ok: false, status: 500, json: async () => ({}) } as Response
      }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toContain('PPO B'))

    await userEvent.click(document.querySelector('#model [data-run="ppo-a"]') as HTMLElement)
    const retry = await waitFor(() => {
      const el = document.querySelector('#retry')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    expect(document.querySelector('.preview-error')?.textContent).toContain('データを読み込めませんでした。')
    expect(document.querySelector('#play')).toBeNull() // 失敗時も旧走行を再生しない
    expect(document.querySelector('#courses')).not.toBeNull() // 選択は操作できるまま

    await userEvent.click(retry)
    await waitFor(() => expect(document.querySelector('#sub')?.textContent).toContain('PPO A'))
    expect(location.search).toContain('model=ppo-a')
    expect(document.querySelector('#retry')).toBeNull()
    expect(document.querySelector('#play')).not.toBeNull()
  })

  it('一覧の読み込みに失敗しても再試行できる（#477）', async () => {
    let failing = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (failing) return { ok: false, status: 404, json: async () => ({}) } as Response
      let body: unknown = { dt: 0.05, laps: { oval: lap, fuji: lap, 'suzuka-south': lap, 'suzuka-circuit': lap } }
      if (url.includes('index_')) body = index
      else if (url.includes('benchmark_k2')) body = collectionBench
      else if (url.includes('benchmark_')) body = bench
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Preview />)
    expect(await screen.findByText('データを読み込めませんでした。')).toBeTruthy()
    failing = false
    await userEvent.click(document.querySelector('#retry') as HTMLElement)
    await waitFor(() => expect(document.querySelector('#play')).not.toBeNull())
    expect(document.querySelector('#retry')).toBeNull()
  })

  it('盤面は上部固定の枠に入り、再生ボタンは再生スピード調整の並びの左端に置く。選択は枠の下にある（#487・#526・#554）', async () => {
    render(<Preview />)
    await waitFor(() => expect(document.querySelector('#play')).not.toBeNull())
    const sticky = document.querySelector('.preview-sticky') as HTMLElement
    expect(sticky).not.toBeNull()
    expect(sticky.querySelector('#cv')).not.toBeNull()
    // 再生／一時停止はコース（盤面）に重ねず、固定枠の中にも置かない（#526・#554）
    expect(sticky.querySelector('#play')).toBeNull()
    expect(document.querySelector('#play')?.classList.contains('play-overlay')).toBe(false)
    // 再生スピード調整ボタンと同じ並びで、その左端にある（#554）
    const play = document.querySelector('#play') as HTMLElement
    const rateRow = play.parentElement as HTMLElement
    expect(rateRow.classList.contains('ctl-row')).toBe(true)
    expect(rateRow.firstElementChild).toBe(play)
    expect([...rateRow.querySelectorAll('button[data-rate]')].map((b) => b.textContent)).toEqual(['0.5x', '1x', '2x', '4x'])
    // 再生位置・速さ・コース／モデル選択は固定枠の外（スクロールで流れる・盤面の下で操作できる）
    expect(sticky.querySelector('#seek')).toBeNull()
    expect(sticky.querySelector('#courses')).toBeNull()
    expect(sticky.querySelector('#model')).toBeNull()
    expect(sticky.compareDocumentPosition(document.querySelector('#courses') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sticky.compareDocumentPosition(document.querySelector('#model') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // スクロールしても盤面の大きさを変える仕組み（張り付き判定・縮小）は置かない（#528）
    expect(document.querySelector('.preview-sentinel')).toBeNull()
    expect(sticky.classList.contains('is-stuck')).toBe(false)
  })

  it('データを読めないときは、その旨を出す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }) as Response))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Preview />)
    expect(await screen.findByText('データを読み込めませんでした。')).toBeTruthy()
  })
})

describe('存在しないコースの指定（#626）', () => {
  it('現在の版（v9）でオーバルを指定すると、黙って別のコースにせず、理由を出す。有るコースでは出さない', async () => {
    history.replaceState(null, '', '/?v=v9&course=oval&model=ppo-b')
    const { container } = render(<Preview />)
    await waitFor(() => expect(container.querySelector('#course-notice')).not.toBeNull())
    const notice = (container.querySelector('#course-notice') as HTMLElement).textContent ?? ''
    expect(notice).toContain('oval')
    expect(notice).toContain('この版にありません')
    expect(notice).toContain('富士スピードウェイ') // 置き換え先を、名前で示す
    cleanup()
    history.replaceState(null, '', '/?v=v9&course=fuji&model=ppo-b')
    const again = render(<Preview />)
    await waitFor(() => expect(again.container.querySelector('#sub')?.textContent).toBeTruthy())
    expect(again.container.querySelector('#course-notice')).toBeNull()
  })
})
