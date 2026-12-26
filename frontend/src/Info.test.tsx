import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InfoScreen, { validationText } from './Info'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 300, min_radius_ratio: 1.2, note: `${label}の説明`, centerline: [[0, 0], [100, 0], [100, 40]] })
const ppo: Run = {
  id: 'ppo-a', name: 'PPO A', kind: 'ppo', created: '2026-12-22T01:35:50.123456+00:00', summary: { completed: 3, total_time: 9 },
  timesteps: 200000, train_seconds: 30, seed: 7, action_mode: 'discrete', reaction: 'human', reward_config: { speed: 0.3 },
}
const adaptive: Run = {
  id: 'adaptive-pure-pursuit', name: 'Adaptive Pure Pursuit（先読み調整）', kind: 'adaptive_pure_pursuit', action_mode: 'continuous',
  created: '2026-12-23T00:00:00+00:00', summary: { completed: 3, total_time: 10 },
  controller: { wide: { lookahead_max: 40, curve_gain: 1 }, narrow: { lookahead_max: 40, curve_gain: 0.5 }, narrow_below_width: 24 },
}
const pp: Run = { id: 'pure-pursuit', name: 'Pure Pursuit（基準）', kind: 'pure-pursuit', created: '2026-12-22T00:00:00+00:00', summary: { completed: 3, total_time: 10 } }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.includes('index_') ? { runs: [pp, ppo, adaptive] } : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('InfoScreen', () => {
  it('選んでいたコース・モデルの情報を出す。登録日時は日本時間。プレビューへ戻るリンクは無い（上のタブがある）', async () => {
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=ppo-a')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('富士スピードウェイ'))
    const text = document.querySelector('#info')?.textContent ?? ''
    expect(text).toContain('登録日時2026-12-22 10:35:50 (JST)')
    expect(text).toContain('人間並み（判断0.25秒・遅れ0.3秒）')
    expect(text).toContain('選択式（実機相当の13種類）')
    expect(text).toContain('コースアウトその時点で終了') // offtrack の無い古い結果
    expect(text).toContain('学習200,000 ステップ、30 秒、シード 7')
    expect(text).toContain('speed 0.3') // 指定した重み
    expect(text).toContain('progress 1') // 指定が無い重みは、既定値
    expect(document.querySelector('#back'), '上のタブがあるため、戻るリンクは要らない').toBeNull()
  })

  it('実寸の版には印刷リンクが出る（v5は版ごとのフォルダ）', async () => {
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info a[href="print/v5/fuji-a4.pdf"]')).not.toBeNull())
    expect(document.querySelector('#info a[href="print/v5/fuji-a3-mat.pdf"]')).not.toBeNull()
    expect(document.querySelector('#info')?.textContent).toContain('学習なしの従来制御')
  })

  it('v7（A3）は、A3横1枚の入稿用PDF（v6と同じコースなので、v6のPDF）だけが出る（A4用は無い）（#256・#184）', async () => {
    history.replaceState(null, '', '/info.html?v=v7&course=fuji&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info a[href="print/v6/fuji-a3.pdf"]')).not.toBeNull())
    expect(document.querySelector('#info a[href$="-a4.pdf"]')).toBeNull()
    expect(document.querySelector('#info a[href$="-a4-film.pdf"]')).toBeNull()
    expect(document.querySelector('#info')?.textContent).toContain('A3横1枚')
    expect(document.querySelector('#info')?.textContent).toContain('426×303mm') // 塗り足し3mm込み（入稿テンプレートと同じ。#173）
    expect(document.querySelector('#info')?.textContent).toContain('Position ID')
    expect(document.querySelector('#print-template')?.getAttribute('href')).toBe('https://www.graphic.jp/download/templates/224')
    const paperShop = document.querySelector('#print-paper-shop')
    expect(paperShop?.getAttribute('href'), '用紙の購入先（#590）').toBe('https://www.switch-science.com/products/6650')
    expect(paperShop?.getAttribute('target')).toBe('_blank')
    expect(paperShop?.getAttribute('rel')).toBe('noopener noreferrer')
    const printService = document.querySelector('#print-service')
    expect(printService?.getAttribute('href'), 'データを送って印刷してもらうサービス（#590）').toBe('https://www.graphic.jp/lineup/toio_playmat')
    expect(printService?.getAttribute('target')).toBe('_blank')
    expect(printService?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(document.querySelector('#info a[href="toio.html?v=v7&course=fuji"]'), '選んだコースを引き継ぐ（#491）').not.toBeNull()
  })

  it('先読み方式の結果は、操作の欄に、AIが決めるものを出す（#287）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: [{ ...ppo, action_mode: 'lookahead_speed' }] } : { courses: [course('oval', 'オーバル')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v7&model=ppo-a')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('AIが先読み距離と目標速度を決める'))
  })

  it('先読み調整（第三の種別）は、機械学習を使わないことと、設定を出す', async () => {
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=adaptive-pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('先読み距離を、速さと前方のカーブに応じて'))
    const text = document.querySelector('#info')?.textContent ?? ''
    expect(text).toContain('機械学習は使いません')
    expect(text).toContain('設定（広い道）先読みの上限 40 / 曲がりへの反応 1')
    expect(text).toContain('設定（幅 24 より細い道）先読みの上限 40 / 曲がりへの反応 0.5')
    expect(text).not.toContain('モデルファイル')
  })

  it('印刷用PDFは、全てのコースの分が、ボタンで並ぶ。選んだコースが先頭（#275）', async () => {
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelectorAll('.print-card')).toHaveLength(2))
    const cards = [...document.querySelectorAll('.print-card')]
    expect(cards.map((c) => c.getAttribute('data-course')), '選んだコースが先頭').toEqual(['fuji', 'oval'])
    expect(cards[0].classList.contains('selected')).toBe(true)
    for (const id of ['fuji', 'oval']) {
      for (const f of ['a4', 'a4-film', 'a3-mat']) {
        const a = document.querySelector(`.print-card[data-course="${id}"] a.btn-link[href="print/v5/${id}-${f}.pdf"]`)
        expect(a, `${id} ${f}`).not.toBeNull()
      }
    }
  })

  it('現在の版（v9）の印刷用PDFには鈴鹿南と筑波も並び、富士も残り、全て新規タブで開く（#510・#527・#538）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown = { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ'), course('suzuka-circuit', '鈴鹿サーキット')], vehicle: { body: 23 } }
      if (url.includes('index_')) body = { runs: [pp] }
      if (url.includes('benchmark_k2')) body = { courses: [course('suzuka-south', '鈴鹿南コース'), course('suzuka-circuit', '鈴鹿サーキット'), course('tsukuba-circuit', '筑波サーキット'), course('mobility-resort-motegi', 'モビリティリゾートもてぎ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v9&course=suzuka-south&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelectorAll('.print-card')).toHaveLength(6))
    const cards = [...document.querySelectorAll('.print-card')]
    expect(cards.map((c) => c.getAttribute('data-course')), '選んだ鈴鹿南コースが先頭で、富士を含む既存コースも残り、筑波も並ぶ')
      .toEqual(['suzuka-south', 'oval', 'fuji', 'suzuka-circuit', 'tsukuba-circuit', 'mobility-resort-motegi'])
    expect(cards[0].classList.contains('selected')).toBe(true)
    const south = document.querySelector('.print-card[data-course="suzuka-south"] a.btn-link')
    expect(south?.getAttribute('href'), '鈴鹿南コースはコース集のPDF').toBe('print/collection/suzuka-south-a3.pdf')
    const fuji = document.querySelector('.print-card[data-course="fuji"] a.btn-link')
    expect(fuji?.getAttribute('href'), '富士スピードウェイの印刷カードが復元されている').toBe('print/v8/fuji-a3.pdf')
    expect(document.querySelector('.print-card[data-course="tsukuba-circuit"] a.btn-link')?.getAttribute('href'), '筑波サーキットはコース集のPDF').toBe('print/collection/tsukuba-circuit-a3.pdf')
    expect(document.querySelector('.print-card[data-course="mobility-resort-motegi"] a.btn-link')?.getAttribute('href'), 'もてぎはコース集のPDF（#603）').toBe('print/collection/mobility-resort-motegi-a3.pdf')
    expect(document.querySelector('#info a[href="toio.html?v=k2&course=suzuka-south"]'), '鈴鹿南はコース集の版で引き継ぐ（#491）').not.toBeNull()
    // 開発用マット用PDF（#509）: 現在の版v9はv8と同じコース形なのでprint/v8/、鈴鹿南・筑波はコース集（k2）の置き場所
    for (const [id, href] of [['oval', 'print/v8/oval-a3-devmat.pdf'], ['fuji', 'print/v8/fuji-a3-devmat.pdf'], ['suzuka-circuit', 'print/v8/suzuka-circuit-a3-devmat.pdf'], ['suzuka-south', 'print/collection/suzuka-south-a3-devmat.pdf'], ['tsukuba-circuit', 'print/collection/tsukuba-circuit-a3-devmat.pdf'], ['mobility-resort-motegi', 'print/collection/mobility-resort-motegi-a3-devmat.pdf']] as const) {
      expect(document.querySelector(`.print-card[data-course="${id}"] a.btn-link[href="${href}"]`), `${id} 開発用マット用`).not.toBeNull()
    }
    expect(document.querySelector('#info')?.textContent).toContain('黒インクを使わない設定')
    for (const a of document.querySelectorAll('.print-card a.btn-link')) {
      expect(a.getAttribute('target'), '印刷用PDFは新規タブで開く').toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    }
  })

  it('アンカーチップがあり、印刷カードは選択中だけ展開・他と入稿条件は折りたたみ。zipは新規タブ（#496）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_')
        ? { runs: [{ ...ppo, model: 'models/ppo-a.zip', validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.58 } } }] }
        : { courses: [course('oval', 'オーバル'), course('fuji', '富士スピードウェイ')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v5&course=fuji&model=ppo-a')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelectorAll('.print-card')).toHaveLength(2))
    const chips = [...document.querySelectorAll('.info-anchors a')]
    expect(chips.map((a) => a.textContent)).toEqual(['コース', '印刷', 'モデル', '検証'])
    expect(chips.map((a) => a.getAttribute('href'))).toEqual(['#info-course', '#info-print', '#info-model', '#info-validation'])
    for (const id of ['info-course', 'info-print', 'info-model', 'info-validation']) {
      expect(document.querySelector(`#${id}`), id).not.toBeNull()
    }
    const selected = document.querySelector('.print-card[data-course="fuji"]') as HTMLElement
    expect(selected.tagName, '選択中コースだけ展開').toBe('DIV')
    const other = document.querySelector('.print-card[data-course="oval"]') as HTMLDetailsElement
    expect(other.tagName, '他コースは折りたたみ').toBe('DETAILS')
    expect(other.open).toBe(false)
    expect(other.querySelector('a.btn-link[href="print/v5/oval-a4.pdf"]'), '開けばPDFボタンがある').not.toBeNull()
    const note = document.querySelector('.print-note') as HTMLDetailsElement
    expect(note.open, '入稿・印刷の条件は折りたたみ').toBe(false)
    expect(note.textContent).toContain('自宅のプリンター用')
    const zip = document.querySelector('#info a[href="models/ppo-a.zip"]')
    expect(zip?.getAttribute('target'), 'zipは新規タブで開く').toBe('_blank')
    expect(zip?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('v7は、A3用PDFのボタンだけ（v6のPDFを使う）。プレビューへ戻るリンクも無い', async () => {
    history.replaceState(null, '', '/info.html?v=v7&course=oval&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelectorAll('.print-card')).toHaveLength(2))
    expect(document.querySelectorAll('.print-card a.btn-link')).toHaveLength(2)
    expect(document.querySelector('.print-card[data-course="fuji"] a.btn-link')?.getAttribute('href')).toBe('print/v6/fuji-a3.pdf')
    expect(document.querySelector('#info a[href$="-a3-devmat.pdf"]'), 'アーカイブ（v7）は開発用マット用PDFを配布しない（#509）').toBeNull()
    expect(document.querySelector('#info a[href$="-a4.pdf"]')).toBeNull()
    expect(document.querySelector('#back')).toBeNull()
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
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('オーバル'))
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
      const body = url.includes('index_') ? { runs: [{ ...pp, offtrack: 'respawn' }] } : { courses: [course('oval', 'オーバル')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v5&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('コースアウトその場でスピンし、道路中央へ移動して再開'))
  })

  it('検証の成績が、広い道と、学習と同じ条件の2つ出る（#123）', async () => {
    const run = { ...pp, validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9.58 }, same: { completion_rate: 0.95, mean_lap_time: 7.03 } } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('index_') ? { runs: [run] } : { courses: [course('oval', 'オーバル')], vehicle: { body: 23 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    history.replaceState(null, '', '/info.html?v=v5&model=pure-pursuit')
    render(<InfoScreen />)
    await waitFor(() => expect(document.querySelector('#info')?.textContent).toContain('広いランダムな道（20本）完走 100%・平均 9.58秒'))
    expect(document.querySelector('#info')?.textContent).toContain('学習と同じ条件の別のコース（20本）完走 95%・平均 7.03秒')
  })

  it('完走できなかった検証は、タイムを出さない。同じ条件が無ければ、1つだけ出る', () => {
    expect(validationText({ completion_rate: 0, mean_lap_time: null })).toBe('完走 0%')
    expect(validationText({ completion_rate: 0.5, mean_lap_time: 12.345 })).toBe('完走 50%・平均 12.35秒')
  })
})
