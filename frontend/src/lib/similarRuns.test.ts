import { describe, expect, it } from 'vitest'
import { DEFAULT_HYPERPARAMETERS } from './runs'
import { cloudCandidates, findSimilarRuns, oldCourseLabel, publishedCandidates, type Candidate } from './similarRuns'
import { defaultForm, type Form, type Job, type Options } from './training'
import type { Run } from './types'

const defaults = { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5, racing_line: 0, edge_start: 0.6 }
const OPTIONS: Options = {
  modes: { quick: 50000, standard: 200000, deep: 1000000 }, max_timesteps: 1000000, budget: 0.1,
  action_modes: ['continuous', 'discrete'], reactions: ['none', 'fast', 'human'], hyperparameters: [], reward_defaults: defaults,
  limits: { per_user_daily: 50, used_today: 0, remaining_today: 50 },
}
const form = (over: Partial<Form> = {}): Form => ({ ...defaultForm(OPTIONS), ...over })

// 初期値のフォーム（クイック・選択式・ふつう）と、全く同じ設定の結果
const run = (id: string, over: Partial<Run> = {}): Run => ({
  id, name: id, kind: 'ppo', created: '2026-12-22T01:00:00Z', summary: { completed: 3, courses: 3, total_time: 20 },
  timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0, reward_config: { ...defaults }, hyperparameters: { ...DEFAULT_HYPERPARAMETERS },
  course_conditions: { shape: 'normal' }, ...over,
})
const find = (f: Form, ...runs: Run[]) => findSimilarRuns(f, OPTIONS, runs.map((r): Candidate => ({ run: r, version: 'v9' })))
const ids = (f: Form, ...runs: Run[]) => find(f, ...runs).similar.map((s) => s.run.id)
const weights = (over: Record<string, number>) => ({ ...defaults, ...over })

describe('findSimilarRuns: 近い順（#335）', () => {
  it('近い順に、最大3件。同じ近さなら、新しい順', () => {
    const runs = [
      run('w3', { reward_config: weights({ speed: 0.4 }) }),
      run('w1-old', { reward_config: weights({ speed: 0.2 }), created: '2026-12-20T01:00:00Z' }),
      run('w5', { reward_config: weights({ speed: 0.6 }) }),
      run('w1-new', { reward_config: weights({ heading: 0.3 }), created: '2026-12-23T01:00:00Z' }),
    ]
    expect(ids(form(), ...runs)).toEqual(['w1-new', 'w1-old', 'w3'])
  })

  it('フォームを変えると、絞り込みも変わる。操作のしかた・コースが違うものは、出ない', () => {
    const runs = [run('d'), run('c', { action_mode: 'continuous' }), run('h', { course_conditions: { shape: 'tough' } }), run('fuji', { course_conditions: { shape: 'fuji_like' } })]
    expect(ids(form(), ...runs)).toEqual(['d'])
    expect(ids(form({ actionMode: 'continuous' }), ...runs)).toEqual(['c'])
    expect(ids(form({ course: 'hard' }), ...runs)).toEqual(['h'])
    expect(ids(form({ course: 'expert' }), ...runs)).toEqual([])
  })

  it('学習の量は、隣の量（5倍）まで。報酬の重みは、ずれの合計がスライダー1本分まで', () => {
    const steps = [run('quick'), run('standard', { timesteps: 200000 }), run('deep', { timesteps: 1000000 })]
    expect(ids(form(), ...steps)).toEqual(['quick', 'standard'])
    expect(ids(form({ mode: 'standard' }), ...steps)).toEqual(['standard', 'quick', 'deep'])
    // 速さ 0.1→1.0（0.9本分）は近い。向き 0.2→0.4 も足すと、1本分を超える
    expect(ids(form(), run('in', { reward_config: weights({ speed: 1 }) }), run('out', { reward_config: weights({ speed: 1, heading: 0.4 }) }))).toEqual(['in'])
  })

  it('以前の選択肢（易しい・標準・A4に収まる細い道）の結果は、「ふつう」として比べる（#338）', () => {
    const olds = ['easy', 'standard', 'a4-tight'].map((c) => run(c, { course_choice: c, course_conditions: '以前の名前' }))
    expect(ids(form(), ...olds).sort((a, b) => a.localeCompare(b))).toEqual(['a4-tight', 'easy', 'standard'])
    expect(olds.map(oldCourseLabel)).toEqual(['易しい', '標準', 'A4に収まる細い道']) // 当時の名前は、画面に添える
    expect(oldCourseLabel(run('now', { course_choice: 'normal' }))).toBeNull()
  })
})

describe('findSimilarRuns: 全く同じ設定', () => {
  it('全ての項目が一致する結果があれば、いちばん新しいものを返す。種（seed）は、比べない', () => {
    const { same, similar } = find(form(), run('old', { created: '2026-12-20T01:00:00Z' }), run('new', { seed: 7 }))
    expect(same?.run.id).toBe('new')
    expect(similar[0].differences).toEqual([])
  })

  it('重みは、画面の刻み（0.05）で丸めて比べる。空欄（NaN）は、既定として比べる', () => {
    expect(find(form(), run('r', { reward_config: weights({ speed: 0.1 + 1e-9 }) })).same?.run.id).toBe('r')
    expect(find(form({ weights: weights({ speed: NaN }) }), run('r')).same?.run.id).toBe('r')
    expect(find(form({ weights: weights({ speed: 0.15 }) }), run('r')).same).toBeNull()
  })

  it.each<[string, Partial<Form>, Partial<Run>, string]>([
    ['学習の量', { mode: 'standard' }, {}, '学習の量'],
    ['報酬の重み', { weights: weights({ progress: 1.5 }) }, {}, '報酬の重み'],
    ['人間らしさ', { reaction: 'human' }, {}, '人間らしさ'],
    ['学習のパラメータ', {}, { hyperparameters: { ...DEFAULT_HYPERPARAMETERS, gamma: 0.9 } }, '画面で変えられない設定（学習率など）'],
    ['画面に無い報酬', {}, { reward_config: weights({ off_track_penalty: -10 }) }, '画面で変えられない設定（学習率など）'],
    ['続きの元（フォームだけ）', { parent: 't1' }, {}, '続きの元'],
    ['続きの元（結果だけ）', {}, { resume_from: 'cloud/t1/model.zip' }, '続きの元'],
  ])('%s が違えば、同じ設定ではない。違う項目の名前が出る', (_, f, r, name) => {
    const { same, similar } = find(form(f), run('r', r))
    expect(same).toBeNull()
    expect(similar[0].differences).toEqual([name])
  })

  it('続きの元も同じなら、同じ設定', () => {
    expect(find(form({ parent: 't1' }), run('r', { resume_from: 'cloud/t1/model.zip' })).same?.run.id).toBe('r')
  })
})

describe('findSimilarRuns: 比べられない結果', () => {
  it.each<[string, Partial<Run>]>([
    ['学習の量', { timesteps: undefined }],
    ['操作のしかた', { action_mode: undefined }],
    ['反応の遅れ', { reaction: undefined }],
    ['報酬の重み（全て）', { reward_config: undefined }],
    ['報酬の重み（一部）', { reward_config: { progress: 1, speed: 0.1 } }],
    ['学習のパラメータ', { hyperparameters: undefined }],
    ['コース', { course_conditions: undefined }],
  ])('%s が保存されていない古い結果は、比べず、除いて数える', (_, over) => {
    expect(find(form(), run('old', over))).toEqual({ similar: [], same: null, excluded: 1 })
  })

  it('基準（Pure Pursuit）は、学習していないので、出さず、数えない', () => {
    expect(find(form(), run('pp', { kind: 'pure_pursuit' }))).toEqual({ similar: [], same: null, excluded: 0 })
  })
})

describe('比べる相手', () => {
  const job = (over: Partial<Job> = {}): Job => ({
    training_id: 't1', status: 'COMPLETED', progress: 1, created_at: '2026-12-22T01:00:00Z', started_at: null, completed_at: null,
    training_config: { timesteps: 50000, action_mode: 'discrete', reaction: 'none', seed: 0 }, reward_config: {}, track_set: { difficulty: 'normal' }, parent_model_id: null,
    estimated_cost: 0, actual_cost_estimate: 0, budget: 0.1, error: null,
    evaluation_result: { version: 'v9', fixed: { completed: 3, courses: 3, total_time: 20, lap_times: {} } }, ...over,
  })

  it('自分のクラウド学習: 完了したものだけ。既定と違う重みしか保存していないので、無い値は、既定で補って比べる', () => {
    const list = cloudCandidates([job(), job({ training_id: 'run', status: 'RUNNING' }), job({ training_id: 'w', reward_config: { speed: 0.3 } })])
    expect(list.map((c) => [c.run.id, c.version])).toEqual([['cloud-t1', 'v9'], ['cloud-w', 'v9']])
    const { same, similar, excluded } = findSimilarRuns(form(), OPTIONS, list)
    expect(same?.run.id).toBe('cloud-t1')
    expect(similar.map((s) => s.differences)).toEqual([[], ['報酬の重み']])
    expect(excluded).toBe(0)
  })

  it('計測した版の記録が無いクラウド学習は、版を持たない（結果の詳細は、開けない）', () => {
    expect(cloudCandidates([job({ evaluation_result: { ...job().evaluation_result, version: undefined } })])[0].version).toBeNull()
  })

  it('公開している結果: 今の版で未計測なら、1つ前の版の結果を使う。同じ結果は、重ねて出さない', () => {
    const list = publishedCandidates([run('a'), run('b', { unmeasured: true }), run('c', { unmeasured: true })], [run('a'), run('b')])
    expect(list.map((c) => [c.run.id, c.version, c.run.unmeasured ?? false])).toEqual([['a', 'v9', false], ['b', 'v8', false], ['c', 'v9', true]])
  })
})
