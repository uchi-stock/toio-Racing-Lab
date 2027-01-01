import { describe, expect, it, vi } from 'vitest'
import { ACTION_LABEL, ApiError, bestJobId, buildRequest, courseChoiceOfRun, currentCourseChoice, defaultForm, formatCost, countedFixed, formFromRun, formatSeconds, isActive, isLookaheadMode, summaryLine, trainingApi, type Evaluation, type Job, type Options } from './training'
import type { Run } from './types'

const REWARD_DEFAULTS = { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 }

describe('lib/training', () => {
  it('依頼は、既定と違う重みだけを送り、コースの選び方と続きの元を入れる', () => {
    const d = REWARD_DEFAULTS
    const form = { mode: 'quick', actionMode: 'discrete', reaction: 'fast', weights: { ...d, speed: 0.3, idle_turn: NaN }, course: 'hard', parent: 'p1' }
    expect(buildRequest(form, d)).toEqual({
      training_config: { mode: 'quick', action_mode: 'discrete', reaction: 'fast' },
      reward_config: { speed: 0.3 }, // 空欄（NaN）は、送らない
      track_set: { difficulty: 'hard' }, parent_model_id: 'p1',
    })
    expect(buildRequest({ ...form, parent: '', course: 'unknown' }, d).track_set).toEqual({ difficulty: 'normal' })
  })

  it('表示の整形・状態', () => {
    expect(formatCost(0.0004)).toBe('$0.0004')
    expect(formatCost(0.0123)).toBe('$0.012')
    expect(formatSeconds(49)).toBe('約49秒')
    expect(formatSeconds(300)).toBe('約5分')
    expect(summaryLine(null)).toBe('結果を計測中です')
    expect(isActive('RUNNING')).toBe(true)
    expect(isActive('COMPLETED')).toBe(false)
    expect(isActive('BUDGET_EXCEEDED')).toBe(false)
  })

  it('API: セッションが無い・期限切れ・通信失敗・サーバーの理由を、利用者向けの言葉にする', async () => {
    const mk = (fetchFn: typeof fetch, token: string | null = 'tok') => trainingApi('https://api.example', () => token, fetchFn)
    await expect(mk(vi.fn(), null).list()).rejects.toMatchObject({ status: 401, message: 'ログインしてください' })
    await expect(mk(vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }) as Response)).list()).rejects.toThrow('期限が切れました')
    await expect(mk(vi.fn(async () => { throw new TypeError('x') })).list()).rejects.toThrow('通信できませんでした')
    await expect(mk(vi.fn(async () => ({ ok: false, status: 422, json: async () => ({ error: '予算を超えます' }) }) as Response)).list()).rejects.toThrow('予算を超えます')
    await expect(mk(vi.fn(async () => ({ ok: false, status: 500, json: async () => { throw new Error('x') } }) as unknown as Response)).list()).rejects.toThrow('しばらくしてから')
    expect(new ApiError('x', 1).status).toBe(1)
  })
})

describe('コースの選び方を、今の三択にそろえる（#338）', () => {
  const run = (over: Partial<Run>): Run => ({ id: 'r', name: 'r', kind: 'ppo', created: '', summary: { completed: 0, total_time: null }, ...over })

  it('以前の選択肢のidは「ふつう」。今のidは、そのまま。知らないid・無いときは null', () => {
    expect(['easy', 'standard', 'a4-tight', 'normal', 'hard', 'expert'].map(currentCourseChoice)).toEqual(['normal', 'normal', 'normal', 'normal', 'hard', 'expert'])
    expect(currentCourseChoice('unknown')).toBeNull()
    expect(currentCourseChoice(undefined)).toBeNull()
  })

  it('結果から設定を引き継ぐとき、以前の選択肢は「ふつう」に入る。コースについての注意は、出ない', () => {
    const options: Options = {
      modes: { quick: 50000 }, max_timesteps: 1000000, budget: 0.1, action_modes: ['discrete'], reactions: ['none'], hyperparameters: [],
      reward_defaults: REWARD_DEFAULTS, limits: { per_user_daily: 50, used_today: 0, remaining_today: 50 },
    }
    expect(defaultForm(options).course).toBe('normal')
    const imported = (course_choice: string) => formFromRun(run({ course_choice, course_conditions: '当時の名前' }), options)
    for (const id of ['easy', 'standard', 'a4-tight']) {
      expect(imported(id).form.course, id).toBe('normal')
      expect(imported(id).notes.filter((n) => n.startsWith('コース')), id).toEqual([])
    }
    expect(imported('expert').form.course).toBe('expert') // 今の選択肢は、そのまま
  })

  it('結果どうしを比べるとき、以前の「易しい・標準・A4」と、今の「ふつう」は、同じ選び方になる。難しい・最難とは、別になる', () => {
    const now = courseChoiceOfRun(run({ course_choice: 'normal' }))
    for (const id of ['easy', 'standard', 'a4-tight']) expect(courseChoiceOfRun(run({ course_choice: id })), id).toBe(now)
    expect(courseChoiceOfRun(run({ course_choice: 'hard' }))).not.toBe(now)
    // 公開している結果は、idが無い。保存された条件から探す
    expect(courseChoiceOfRun(run({ course_conditions: { shape: 'any', fit_a4: true, min_radius_ratio: 0.4 } }))).toBe(now)
    expect(courseChoiceOfRun(run({ course_conditions: { shape: 'normal' } }))).toBe(now)
    expect(courseChoiceOfRun(run({ course_conditions: { shape: 'fuji_like' } }))).toBeNull()
    expect(courseChoiceOfRun(run({}))).toBeNull()
  })
})

describe('先読み方式（#287）', () => {
  it('名前がある。先読み方式だけが、反応の遅れを指定できない', () => {
    expect(ACTION_LABEL.lookahead).toBe('AIが先読み距離を決める')
    expect(ACTION_LABEL.lookahead_speed).toBe('AIが先読み距離と速さを決める')
    expect(isLookaheadMode('lookahead')).toBe(true)
    expect(isLookaheadMode('lookahead_speed')).toBe(true)
    expect(isLookaheadMode('lookahead_speed_residual')).toBe(true) // 規則の修正を学習する操作（#171 Phase 3c）
    expect(ACTION_LABEL.lookahead_speed_residual).toBe('AIが規則を直す（先読み距離と速さ）')
    expect(isLookaheadMode('discrete')).toBe(false)
    expect(isLookaheadMode('continuous')).toBe(false)
  })
})

describe('固定コースの集計は、走行履歴の表と同じ5コース（#632）', () => {
  const evaluation = (version: string, oval: number, fuji: number | null): Evaluation => ({
    version,
    fixed: { completed: fuji == null ? 2 : 3, courses: 3, total_time: oval + (fuji ?? 0) + 10, lap_times: { oval, fuji, 'suzuka-circuit': 10 } },
  })
  const job = (id: string, e: Evaluation) => ({ training_id: id, status: 'COMPLETED', evaluation_result: e }) as unknown as Job

  it('現在の版（v9）は、オーバルを除いて数え直す。タイムの記録は、変えない', () => {
    const e = evaluation('v9', 5, 7)
    expect(countedFixed(e)).toMatchObject({ completed: 2, courses: 2, total_time: 17 })
    expect(countedFixed(e)?.lap_times).toEqual({ oval: 5, fuji: 7, 'suzuka-circuit': 10 })
    expect(summaryLine(e)).toBe('合計 17.0 秒（完走 2/2）')
    expect(countedFixed(evaluation('v9', 5, null))).toMatchObject({ completed: 1, courses: 2, total_time: 10 })
  })
  it('旧版（v8）の学習は、そのまま', () => {
    expect(countedFixed(evaluation('v8', 5, 7))).toMatchObject({ completed: 3, courses: 3, total_time: 22 })
  })
  it('ベストは、数え直した合計で選ぶ', () => {
    expect(bestJobId([job('oval-fast', evaluation('v9', 1, 9)), job('five-fast', evaluation('v9', 20, 8))])).toBe('five-fast')
  })
})
