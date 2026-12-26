import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_KEY } from './lib/auth'
import { REWARD_FIELDS, formFromRun, changedWeightCount, weightsSummary, type Job } from './lib/training'
import Train from './Train'

// 学習の依頼API（#141）は、偽物に差し替える。本物のAWS・学習は、使わない（#25）。
vi.mock('./lib/auth', async (orig) => ({ ...(await orig<typeof import('./lib/auth')>()), authConfig: () => ({ clientId: 'c', apiUrl: 'https://api.example' }) }))

const frames = Array.from({ length: 21 }, (_, i) => [i * 5, 0, 0])
const course = (id: string, label: string) => ({
  id, label, width: 20, length: 300, min_radius_ratio: 1.2, centerline: [[0, 0], [100, 0], [100, 40], [0, 40]],
})
const bench = { courses: [course('oval', 'オーバル（易しい）'), course('fuji', '富士スピードウェイ（標準）')], vehicle: { body: 23 } }

const OPTIONS = {
  modes: { quick: 50000, standard: 200000, deep: 1000000 }, max_timesteps: 1000000, budget: 0.1,
  action_modes: ['continuous', 'discrete', 'lookahead', 'lookahead_speed'], reactions: ['none', 'fast', 'human'], hyperparameters: ['learning_rate'],
  reward_defaults: { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 },
  limits: { per_user_daily: 50, used_today: 3, remaining_today: 47 },
}

const job = (over: Partial<Job> = {}): Job => ({
  training_id: 't1', status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:35:50Z', started_at: null, completed_at: null,
  training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: {}, track_set: {}, parent_model_id: null,
  estimated_cost: 0.0004, actual_cost_estimate: 0.0004, budget: 0.1, error: null,
  evaluation_result: {
    fixed: { completed: 3, courses: 2, total_time: 21.5, lap_times: { oval: 6.5, fuji: 15 }, respawns: { oval: 0, fuji: 2 } },
    validation: { episodes: 20, wide: { completion_rate: 0.5, mean_lap_time: 9.5 } }, version: 'v5', has_laps: true,
  },
  ...over,
})

interface Calls { url: string; method: string; body?: unknown }
let calls: Calls[]
let trainings: Job[]
let createReply: { status: number; body: unknown }
let indexRuns: unknown[] // 走行結果の一覧（?from= で、設定を入れる元。#234）

function mockFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
    if (url.includes('index_')) return ok({ runs: indexRuns })
    if (url.includes('benchmark_')) return ok(bench)
    if (url.endsWith('/trainings/options')) return ok(OPTIONS)
    if (url.endsWith('/trainings/estimate')) return ok({ estimated_cost: 0.0004, seconds: 49, budget: 0.1, allowed: true })
    if (url.endsWith('/laps')) return ok({ dt: 0.05, laps: { oval: { completed: true, lap_time: 1, frames }, fuji: { completed: false, lap_time: null, frames } } })
    if (url.endsWith('/trainings') && method === 'POST') return ok(createReply.body, createReply.status)
    if (url.endsWith('/trainings')) return ok({ trainings, limits: OPTIONS.limits })
    return ok({}, 404)
  }))
}

beforeEach(() => {
  calls = []
  trainings = []
  indexRuns = []
  history.replaceState(null, '', '/train.html')
  createReply = { status: 202, body: { training: job({ training_id: 'new1', status: 'QUEUED', progress: 0, evaluation_result: null }), limits: { ...OPTIONS.limits, used_today: 4, remaining_today: 46 } } }
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'tok', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  mockFetch()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear() })

describe('学習画面', () => {
  it('ログイン前は、案内だけを出し、APIを呼ばない', async () => {
    localStorage.clear()
    render(<Train />)
    expect(await screen.findByText('ログインが必要です')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '学習の手順の解説を開く' })).toBeNull()
    expect(calls.filter((c) => c.url.includes('/trainings'))).toHaveLength(0)
  })

  it('設定を決めて学習を始めると、依頼を送り、一覧の先頭に出る。送るのは、既定と違う重みだけ', async () => {
    const user = userEvent.setup()
    render(<Train />)
    const start = await screen.findByRole('button', { name: /学習を始める/ })
    expect(start.textContent).toContain('今日の残り 47回')
    await user.click(document.querySelector('[data-mode="standard"]') as HTMLElement)
    await user.click(document.querySelector('[data-action="continuous"]') as HTMLElement)
    await user.click(screen.getByText('走りの性格を調整する'))
    const speed = document.querySelector('[data-weight="speed"]') as HTMLInputElement
    fireEvent.change(speed, { target: { value: '0.3' } }) // スライダーを動かす
    await user.click(start)

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(true))
    const sent = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/trainings')).at(-1)!.body as Record<string, unknown>
    expect(sent.training_config).toEqual({ mode: 'standard', action_mode: 'continuous', reaction: 'none' })
    expect(sent.reward_config).toEqual({ speed: 0.3 }) // 変えた重みだけ
    expect(sent.track_set).toEqual({ difficulty: 'normal' })
    await waitFor(() => expect(document.querySelector('[data-job="new1"]')).toBeTruthy())
    expect(screen.getByRole('button', { name: /今日の残り 46回/ })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('アプリを閉じても')
    // 認証は、セッションの印で行う
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => (init?.headers as Record<string, string> | undefined)?.Authorization === 'Bearer tok')).toBe(true)
  })

  it('先読み方式を選べる。反応の遅れは指定できず、依頼には、反応なしで送る（#287）', async () => {
    const user = userEvent.setup()
    render(<Train />)
    const start = await screen.findByRole('button', { name: /学習を始める/ })
    await user.click(document.querySelector('[data-action="continuous"]') as HTMLElement)
    await user.click(screen.getByText(/人間らしさ/))
    await user.click(document.querySelector('[data-reaction="fast"]') as HTMLElement) // 先に、反応を速くしておく
    await user.click(document.querySelector('[data-action="lookahead_speed"]') as HTMLElement)
    expect(document.querySelector('[data-action="lookahead_speed"]')?.textContent).toBe('AIが先読み距離と速さを決める')
    expect(document.querySelector('[data-reaction="none"]')?.className, '反応は、なしに戻る').toBe('on')
    expect((document.querySelector('[data-reaction="fast"]') as HTMLButtonElement).disabled).toBe(true)
    expect((document.querySelector('[data-reaction="human"]') as HTMLButtonElement).disabled).toBe(true)
    expect(document.querySelector('#reaction-hint')?.textContent).toContain('まだ指定できません')
    await user.click(start)
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(true))
    const sent = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/trainings')).at(-1)!.body as Record<string, unknown>
    expect(sent.training_config).toMatchObject({ action_mode: 'lookahead_speed', reaction: 'none' })
    await user.click(document.querySelector('[data-action="discrete"]') as HTMLElement) // 別の方式へ戻すと、また選べる
    expect((document.querySelector('[data-reaction="fast"]') as HTMLButtonElement).disabled).toBe(false)
  })

  it('断られたとき（上限・予算など）は、理由を、そのまま見せる', async () => {
    const user = userEvent.setup()
    createReply = { status: 429, body: { error: '今日の学習の上限（50回）に達しました。日本時間の0時に戻ります' } }
    render(<Train />)
    await user.click(await screen.findByRole('button', { name: /学習を始める/ }))
    expect((await screen.findByRole('status')).textContent).toContain('今日の学習の上限')
  })

  it('今日の残りが0回のときは、始められない', async () => {
    OPTIONS.limits = { ...OPTIONS.limits, remaining_today: 0 }
    try {
      render(<Train />)
      const start = await screen.findByRole('button', { name: /今日の残り 0回/ })
      expect((start as HTMLButtonElement).disabled).toBe(true); expect(document.querySelector('#start-reason')?.textContent).toContain('残りがありません') // 理由は固定バーの直上（#478）
    } finally {
      OPTIONS.limits = { ...OPTIONS.limits, remaining_today: 47 }
    }
  })

  it('完了した学習は、固定コースのタイムとコースアウトを見せる。続きの学習の元にも選べる', async () => {
    trainings = [job()]
    render(<Train />)
    const card = await waitFor(() => {
      const c = document.querySelector('[data-job="t1"]') as HTMLElement
      expect(c).toBeTruthy()
      return c
    })
    expect(within(card).getByText('合計 21.5 秒（完走 3/2）')).toBeTruthy()
    await waitFor(() => expect(within(card).getByText('コースアウト 2回')).toBeTruthy())
    expect(within(card).getByText(/広い道（20本）: 完走 50%/)).toBeTruthy()
    await userEvent.setup().click(screen.getByLabelText('続きから学習する'))
    expect([...document.querySelectorAll('[data-parent-option]')].map((o) => o.getAttribute('data-parent-option'))).toEqual(['', 't1'])
  })

  it('続きから学習できるのは、操作のしかたが同じモデルだけ。操作のしかたを変えると、合わない続きは「最初から」に戻る（#178）', async () => {
    const user = userEvent.setup()
    trainings = [job({ training_id: 'd1' }), job({ training_id: 'c1', training_config: { timesteps: 50000, action_mode: 'continuous', reaction: 'none', seed: 0 } })]
    render(<Train />)
    const parent = await screen.findByLabelText('続きから学習する')
    const values = async () => { await user.click(parent); return [...document.querySelectorAll('[data-parent-option]')].map((o) => o.getAttribute('data-parent-option')) }
    expect(await values()).toEqual(['', 'd1']) // 既定は選択式。選択式のモデルだけ
    await user.click(document.querySelector('[data-parent-option="d1"]') as HTMLElement)
    expect(parent.textContent).not.toContain('最初から')
    await user.click(document.querySelector('[data-action="continuous"]') as HTMLElement)
    expect(parent.textContent).toContain('最初から') // 選んでいた選択式のモデルは、合わないので、外れる
    expect(await values()).toEqual(['', 'c1']) // なめらかに変えると、なめらかのモデルだけ
    await user.click(document.querySelector('[data-parent-option="c1"]') as HTMLElement)
    await user.click(document.querySelector('[data-action="continuous"]') as HTMLElement) // 同じ操作のしかたを、もう一度選んでも、続きは外れない
    expect(parent.textContent).not.toContain('最初から')
  })

  it('「シミュレーター」で、走行データを読み込み、トップページと同じ再生の部品で、コースを切り替えて見られる', async () => {
    const user = userEvent.setup()
    trainings = [job()]
    render(<Train />)
    await user.click(await screen.findByRole('button', { name: 'シミュレーター' }))
    const panel = await waitFor(() => {
      const p = document.querySelector('[data-sim-panel="t1"]') as HTMLElement
      expect(p).toBeTruthy()
      return p
    })
    expect(calls.some((c) => c.url.endsWith('/trainings/t1/laps'))).toBe(true)
    expect(within(panel).getByText('1.00 秒')).toBeTruthy()
    expect(panel.querySelector('canvas#cv')).toBeTruthy() // 共用の再生の部品（トップページと同じ）
    expect(panel.querySelector('#seek')).toBeTruthy()
    await user.click(panel.querySelector('[data-course="fuji"]') as HTMLElement)
    expect(within(panel).getByText(/未完走/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'シミュレーターを閉じる' }))
    expect(document.querySelector('[data-sim-panel]')).toBeNull()
  })

  it('走行データを読めなかったときは、理由を見せる', async () => {
    const user = userEvent.setup()
    trainings = [job()]
    const orig = fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (String(url).endsWith('/laps')
      ? ({ ok: false, status: 404, json: async () => ({ error: '走行データがありません' }) } as Response) : orig(url, init))))
    render(<Train />)
    await user.click(await screen.findByRole('button', { name: 'シミュレーター' }))
    expect(await screen.findByText('走行データがありません')).toBeTruthy()
  })

  it('学習中は、進み具合を出し、しばらくすると、結果を取り直して、完了に変わる', async () => {
    trainings = [job({ training_id: 't2', status: 'RUNNING', progress: 0.4, evaluation_result: null })]
    vi.useFakeTimers({ shouldAdvanceTime: true }) // 再取得の時計も、偽物にするため、表示の前に入れる
    render(<Train />)
    const card = await waitFor(() => {
      const c = document.querySelector('[data-job="t2"]') as HTMLElement
      expect(c).toBeTruthy()
      return c
    })
    expect(within(card).getByText('40%')).toBeTruthy()
    expect(within(card).getByText('学習中')).toBeTruthy()
    trainings = [job({ training_id: 't2' })]
    await act(async () => { await vi.advanceTimersByTimeAsync(5200) })
    await waitFor(() => expect((document.querySelector('[data-job="t2"]') as HTMLElement).getAttribute('data-status')).toBe('COMPLETED'))
    expect(screen.getByText('合計 21.5 秒（完走 3/2）')).toBeTruthy()
  })
})

describe('学習画面の設定（#170）', () => {
  const q = (sel: string) => document.querySelector(sel) as HTMLElement

  it('コースは、絵つきのカードで選べる。選んだものが、分かる', async () => {
    const user = userEvent.setup()
    render(<Train />)
    await screen.findByRole('button', { name: /学習を始める/ })
    const cards = document.querySelectorAll('#course-cards [role="radio"]')
    expect([...cards].map((c) => c.querySelector('b')?.textContent)).toEqual(['ふつう', '難しい', '最難']) // 三択（#338）
    expect(q('#course-shape-note').textContent).toContain('見本の例') // 絵は、決まったシードの見本（#232）
    expect([...cards].map((c) => c.querySelectorAll('svg.course-shape path.road').length)).toEqual([4, 1, 1]) // 上から見た道の形。「ふつう」は、幅のある4つ
    expect(q('[data-course-choice="normal"]').getAttribute('aria-checked')).toBe('true')
    await user.click(q('[data-course-choice="hard"]'))
    expect(q('[data-course-choice="hard"]').getAttribute('aria-checked')).toBe('true')
    expect(q('[data-course-choice="normal"]').getAttribute('aria-checked')).toBe('false')
    await user.click(screen.getByRole('button', { name: /学習を始める/ }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(true))
    const sent = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/trainings')).at(-1)!.body as Record<string, unknown>
    expect(sent.track_set).toEqual({ difficulty: 'hard' })
  })

  it('「最難」を選ぶと、track_set に expert が入る', async () => {
    const user = userEvent.setup()
    render(<Train />)
    await screen.findByRole('button', { name: /学習を始める/ })
    expect(q('[data-course-choice="expert"]').textContent).toContain('最難')
    await user.click(q('[data-course-choice="expert"]'))
    expect(q('[data-course-choice="expert"]').getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('button', { name: /学習を始める/ }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(true))
    const sent = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/trainings')).at(-1)!.body as Record<string, unknown>
    expect(sent.track_set).toEqual({ difficulty: 'expert' })
  })

  it('報酬の重みは、初めは閉じていて、閉じたままでも、今の状態が分かる', async () => {
    const user = userEvent.setup()
    render(<Train />)
    await screen.findByRole('button', { name: /学習を始める/ })
    expect((q('#weights-panel') as HTMLDetailsElement).open).toBe(false)
    expect((q('#reaction-panel') as HTMLDetailsElement).open).toBe(false)
    expect(q('#weights-state').textContent).toBe('初期値のまま')
    await user.click(screen.getByText('走りの性格を調整する'))
    fireEvent.change(q('[data-weight="speed"]'), { target: { value: '0.5' } })
    fireEvent.change(q('[data-weight="heading"]'), { target: { value: '0.6' } })
    expect(q('#weights-state').textContent).toBe('2項目を変更')
    expect(q('[data-weight-value="speed"]').className).toContain('changed') // 初期値と違う項目は、色で示す
    expect(q('[data-weight-value="speed"]').textContent).toBe('0.5')
  })

  it('スライダーは、範囲と初期値の目印を持ち、「初期値に戻す」で戻る', async () => {
    const user = userEvent.setup()
    render(<Train />)
    await screen.findByRole('button', { name: /学習を始める/ })
    await user.click(screen.getByText('走りの性格を調整する'))
    const sliders = document.querySelectorAll<HTMLInputElement>('input[type="range"][data-weight]')
    expect(sliders).toHaveLength(REWARD_FIELDS.length)
    sliders.forEach((el) => {
      const f = REWARD_FIELDS.find((x) => x.key === el.dataset.weight)!
      expect([el.min, el.max, el.step]).toEqual([String(f.min), String(f.max), String(f.step)])
    })
    expect(document.querySelectorAll('.weight .default-mark')).toHaveLength(REWARD_FIELDS.length) // 初期値の目印
    fireEvent.change(q('[data-weight="speed"]'), { target: { value: '0.9' } })
    expect(q('#weights-state').textContent).toBe('1項目を変更')
    await user.click(q('#weights-reset'))
    expect(q('#weights-state').textContent).toBe('初期値のまま')
    expect((q('[data-weight="speed"]') as HTMLInputElement).value).toBe('0.1')
  })

  it('人間らしさ（反応の遅れ）は、選ぶと、一言の説明が出る', async () => {
    const user = userEvent.setup()
    render(<Train />)
    await screen.findByRole('button', { name: /学習を始める/ })
    expect(q('#reaction-state').textContent).toBe('なし')
    await user.click(screen.getByText('人間らしさ（反応の遅れ）'))
    await user.click(q('[data-reaction="human"]'))
    expect(q('#reaction-state').textContent).toBe('人並み')
    expect(q('#reaction-hint').textContent).toContain('0.3秒遅れて')
  })

  it('要約の関数: 変えた項目の数を数える（空欄・NaNは数えない）', () => {
    const d = { progress: 1, speed: 0.1, lateral: 0.5 }
    expect(weightsSummary(d, d)).toBe('初期値のまま')
    expect(changedWeightCount({ ...d, speed: 0.3, lateral: NaN }, d)).toBe(1)
    expect(weightsSummary({ ...d, speed: 0.3, progress: 2 }, d)).toBe('2項目を変更')
  })
})

// ─── 結果と同じ設定を入れる（#234）。学習は、自動では始まらない（#25）
const savedRun = (over: Record<string, unknown> = {}) => ({
  id: 'ppo1', name: 'PPO 速い', kind: 'ppo', created: '2026-12-22T01:35:50Z', summary: { completed: 3, total_time: 20 },
  timesteps: 200000, action_mode: 'continuous', reaction: 'fast', reward_config: { speed: 0.3, inner_proximity: 0.8 },
  course_conditions: { shape: 'any', fit_a4: true, min_radius_ratio: 0.4, width: [14, 20] },
  ...over,
}) as never

describe('formFromRun（結果の設定を、入力にする）', () => {
  it('全て保存されている結果: 同じ設定が入る。続きの学習は、選ばない。入れられない項目が無ければ、注意は出ない', () => {
    const { form, notes } = formFromRun(savedRun(), OPTIONS)
    expect(form).toMatchObject({ mode: 'standard', actionMode: 'continuous', reaction: 'fast', course: 'normal', parent: '' })
    expect(form.weights).toEqual({ ...OPTIONS.reward_defaults, speed: 0.3, inner_proximity: 0.8 })
    expect(notes).toEqual([])
    expect(OPTIONS.reward_defaults.speed).toBeCloseTo(0.1) // 既定の値の元は、書き換えない
  })

  it('難しいコース（tough）は、「難しい」に入る。報酬の重みの0も、そのまま入る', () => {
    const { form } = formFromRun(savedRun({ course_conditions: { shape: 'tough', fit_a4: true }, reward_config: { speed: 0 } }), OPTIONS)
    expect(form.course).toBe('hard')
    expect(formFromRun(savedRun({ course_conditions: { shape: 'suzuka_like' } }), OPTIONS).form.course).toBe('expert') // 鈴鹿風は「最難」
    expect(form.weights.speed).toBe(0)
  })

  it('昔の結果（条件が足りない）: 入れられない項目は、既定のまま。保存されていない旨が、項目ごとに出る', () => {
    const old = savedRun({ timesteps: undefined, action_mode: undefined, reaction: undefined, reward_config: undefined, course_conditions: null })
    const { form, notes } = formFromRun(old, OPTIONS)
    expect(form).toMatchObject({ mode: 'quick', actionMode: 'discrete', reaction: 'none', course: 'normal' })
    expect(form.weights).toEqual(OPTIONS.reward_defaults)
    expect(notes).toEqual([
      '学習の量: 保存されていないため、既定の値です', '操作のしかた: 保存されていないため、既定の値です',
      '人間並みの反応: 保存されていないため、既定の値です', '報酬の重み: 保存されていないため、既定の値です',
      'コースの選び方: 保存されていないため、既定の値です',
    ])
  })

  it('画面に無い量・コースの条件: 近い「量」にする。選べないコース（富士風など）は、既定にして、理由を出す。細かい学習の設定は、入らない旨を出す', () => {
    const { form, notes } = formFromRun(savedRun({
      timesteps: 70000, course_conditions: { shape: 'fuji_like', fit_a4: true, width: [14, 20] }, hyperparameters: { learning_rate: 0.0003 },
    }), OPTIONS)
    expect(form.mode).toBe('quick') // 70,000 に近いのは、50,000
    expect(form.course).toBe('normal')
    expect(notes).toEqual([
      '学習の量: 元は 70,000 ステップ。近い「クイック」にしました',
      'コースの選び方: 元の条件（富士風、道幅 14〜20、A4に収める）は、この画面で選べないため、既定の「ふつう」にしました',
      '学習率などの細かい設定: この画面では変えられないため、既定の値で学習します',
    ])
  })
})

describe('学習画面: 結果の設定を入れる（?from=）', () => {
  it('?from= の結果と同じ設定が入り、案内が出る。学習は、自動では始まらない', async () => {
    indexRuns = [savedRun()]
    history.replaceState(null, '', '/train.html?from=ppo1&v=v5')
    render(<Train />)
    await waitFor(() => expect(document.querySelector('#imported')).toBeTruthy())
    const notice = document.querySelector('#imported') as HTMLElement
    expect(notice.textContent).toContain('「PPO 速い」の設定を入れました')
    expect(notice.textContent).not.toContain('自動では始まりません') // 長い説明は、ℹ️のモーダルに入れる（#337）
    expect(screen.queryByRole('dialog'), 'モーダルは、自動では開かない').toBeNull()
    expect(document.querySelector('[data-mode="standard"]')?.className).toBe('on')
    expect(document.querySelector('[data-action="continuous"]')?.className).toBe('on')
    expect(document.querySelector('#parent')?.textContent).toContain('最初から') // 続きではなく、最初から
    await new Promise((r) => setTimeout(r, 50))
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(false) // 費用が出るので、押すまで始めない
    expect(calls.some((c) => c.url.includes('index_v5'))).toBe(true) // アドレスの版（v=v5）の結果から、設定を入れる
  })

  it('入れた設定は、そのまま依頼になる（変えずに押すと、結果と同じ設定で学習する）', async () => {
    indexRuns = [savedRun()]
    history.replaceState(null, '', '/train.html?from=ppo1&v=v5')
    const user = userEvent.setup()
    render(<Train />)
    await waitFor(() => expect(document.querySelector('#imported')).toBeTruthy())
    await user.click(await screen.findByRole('button', { name: /学習を始める/ }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(true))
    const sent = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/trainings')).at(-1)!.body as Record<string, unknown>
    expect(sent.training_config).toEqual({ mode: 'standard', action_mode: 'continuous', reaction: 'fast' })
    expect(sent.reward_config).toEqual({ speed: 0.3, inner_proximity: 0.8 })
  })

  it('入れられない項目は、案内のℹ️のモーダルに出る（#337）', async () => {
    indexRuns = [savedRun({ reaction: undefined })]
    history.replaceState(null, '', '/train.html?from=ppo1')
    render(<Train />)
    await userEvent.setup().click(await screen.findByRole('button', { name: '引き継いだ設定の解説を開く' }))
    expect(screen.getByRole('dialog').textContent).toContain('人間並みの反応: 保存されていないため、既定の値です')
  })

  it('結果が見つからないとき・学習したモデルでないときは、既定のまま、その旨を出す', async () => {
    indexRuns = [savedRun({ id: 'pp', kind: 'pure_pursuit' })]
    history.replaceState(null, '', '/train.html?from=pp')
    const { unmount } = render(<Train />)
    await waitFor(() => expect(document.querySelector('#imported')).toBeTruthy())
    expect(document.querySelector('#imported')?.textContent).toContain('見つからない')
    expect(document.querySelector('[data-mode="quick"]')?.className).toBe('on')
    unmount()
    history.replaceState(null, '', '/train.html?from=zzz')
    render(<Train />)
    await waitFor(() => expect(document.querySelector('#imported')?.textContent).toContain('見つからない'))
  })

  it('自分のクラウド学習（?from=cloud-<学習のid>）の設定が入る。元は、自分の学習の一覧から探す（#250）', async () => {
    trainings = [job({
      training_id: 'tc', training_config: { timesteps: 200000, action_mode: 'continuous', reaction: 'human', seed: 0 },
      reward_config: { speed: 0.4 }, track_set: { difficulty: 'hard' }, // 学習画面の「難しい」の依頼の中身（COURSE_CHOICES）
    })]
    history.replaceState(null, '', '/train.html?from=cloud-tc&v=v5')
    render(<Train />)
    await waitFor(() => expect(document.querySelector('#imported')).toBeTruthy())
    expect(document.querySelector('#imported')?.textContent).toContain('「自分の学習')
    expect(document.querySelector('#imported')?.textContent).toContain('設定を入れました')
    expect(document.querySelector('[data-mode="standard"]')?.className).toBe('on')
    expect(document.querySelector('[data-action="continuous"]')?.className).toBe('on')
    expect(document.querySelector('[data-course-choice="hard"]')?.getAttribute('aria-checked')).toBe('true')
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/trainings'))).toBe(false) // 学習は、自動では始まらない
  })

  it('自分の学習の一覧に無い id（別の人の学習・消えた学習）は、見つからない旨を出す', async () => {
    history.replaceState(null, '', '/train.html?from=cloud-zzz&v=v5')
    render(<Train />)
    await waitFor(() => expect(document.querySelector('#imported')?.textContent).toContain('見つからない'))
    expect(document.querySelector('[data-mode="quick"]')?.className).toBe('on')
  })

  it('?from= が無いときは、案内を出さない', async () => {
    render(<Train />)
    await screen.findByRole('button', { name: /学習を始める/ })
    expect(document.querySelector('#imported')).toBeNull()
  })
})
