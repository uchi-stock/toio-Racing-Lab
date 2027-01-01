// 学習の依頼API（#141）の呼び出しと、画面に出す値の整え方。
// 費用が出る操作（依頼）は、サーバー側が、ログイン・予算・1日の回数を確認する。ここは、見た目の案内。

import { DEFAULT_VERSION, MAIN_EXCLUDED_COURSES } from './query'
import { countTimes } from './results'
import { courseConditionText } from './runs'
import type { Laps, Run } from './types'

export type JobStatus = 'QUEUED' | 'RUNNING' | 'CHECKPOINTING' | 'EVALUATING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'BUDGET_EXCEEDED'

export interface FixedSummary {
  completed: number
  courses: number
  total_time: number | null
  lap_times: Record<string, number | null>
  respawns?: Record<string, number>
}
export interface Evaluation {
  fixed?: FixedSummary
  validation?: { episodes: number; wide: { completion_rate: number; mean_lap_time: number | null }; same?: { completion_rate: number; mean_lap_time: number | null } }
  version?: string
  has_laps?: boolean
  train_seconds?: number
  timesteps_done?: number
}

export interface Job {
  training_id: string
  status: JobStatus
  progress: number
  created_at: string
  started_at: string | null
  completed_at: string | null
  training_config: { timesteps: number; action_mode: string; reaction: string; seed: number; [k: string]: unknown }
  reward_config: Record<string, number>
  track_set: Record<string, unknown>
  parent_model_id: string | null
  estimated_cost: number
  actual_cost_estimate: number
  budget: number
  evaluation_result: Evaluation | null
  error: string | null
}

export interface Limits {
  per_user_daily: number
  used_today: number
  remaining_today: number
}
export interface Options {
  modes: Record<string, number>
  max_timesteps: number
  budget: number
  action_modes: string[]
  reactions: string[]
  hyperparameters: string[]
  reward_defaults: Record<string, number>
  limits: Limits
}
/** LLMの解説（#168）。ボタンを押したときだけ作り、2回目からは保存済みが返る */
export interface Explanation {
  text: string
  created_at: string | null
  cached: boolean
}
export interface ExplanationLimits {
  per_user_daily: number
  global_daily: number
  used_today: number
  remaining_today: number
}
export interface Estimate {
  estimated_cost: number
  seconds: number
  budget: number
  allowed: boolean
  reason?: string
}
export interface TrainingRequest {
  training_config: Record<string, unknown>
  reward_config: Record<string, number>
  track_set: Record<string, unknown>
  parent_model_id?: string
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

type Fetch = typeof fetch

/** APIの呼び出し口。``getToken`` は、ログイン済みのセッションの印（無ければ ``null``）。 */
export function trainingApi(apiUrl: string, getToken: () => string | null, fetchFn: Fetch = (...a) => fetch(...a)) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = getToken()
    if (!token) throw new ApiError('ログインしてください', 401)
    let res: Response
    try {
      res = await fetchFn(`${apiUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new ApiError('通信できませんでした。電波の良い場所で、もう一度お試しください', 0)
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: string }
    if (!res.ok) {
      if (res.status === 401) throw new ApiError('ログインの期限が切れました。もう一度ログインしてください', 401)
      throw new ApiError(data.error || '学習の操作に失敗しました。しばらくしてから、もう一度お試しください', res.status)
    }
    return data
  }
  return {
    options: () => call<Options>('GET', '/trainings/options'),
    estimate: (req: TrainingRequest) => call<Estimate>('POST', '/trainings/estimate', req),
    create: (req: TrainingRequest) => call<{ training: Job; limits: Limits }>('POST', '/trainings', req),
    list: () => call<{ trainings: Job[]; limits: Limits }>('GET', '/trainings'),
    laps: (id: string) => call<Laps>('GET', `/trainings/${encodeURIComponent(id)}/laps`),
    explanation: (id: string) => call<{ explanation: Explanation; limits: ExplanationLimits }>('POST', `/trainings/${encodeURIComponent(id)}/explanation`),
  }
}

// ---- 画面に出す値 ----

export const STATUS_LABEL: Record<JobStatus, string> = {
  QUEUED: '順番待ち',
  RUNNING: '学習中',
  CHECKPOINTING: '学習中',
  EVALUATING: 'タイムを計測中',
  COMPLETED: '完了',
  FAILED: '失敗',
  CANCELLED: '中止',
  BUDGET_EXCEEDED: '予算オーバー',
}

/** まだ終わっていない（結果が出るのを待つ）状態。 */
export const isActive = (s: JobStatus) => s === 'QUEUED' || s === 'RUNNING' || s === 'CHECKPOINTING' || s === 'EVALUATING'

export const MODE_LABEL: Record<string, string> = { quick: 'クイック', standard: '標準', deep: 'じっくり' }
export const ACTION_LABEL: Record<string, string> = { continuous: 'なめらか（連続）', discrete: '実機と同じ（選択式）', lookahead: 'AIが先読み距離を決める', lookahead_speed: 'AIが先読み距離と速さを決める', lookahead_speed_residual: 'AIが規則を直す（先読み距離と速さ）' }
/** 先読み方式（AIが先読み距離、または先読み距離と目標速度を決める）。反応の遅れは、指定できない（サーバー側と同じ。jobs/runner.py） */
export const isLookaheadMode = (actionMode: string): boolean => actionMode === 'lookahead' || actionMode === 'lookahead_speed' || actionMode === 'lookahead_speed_residual'
export const REACTION_LABEL: Record<string, string> = { none: 'なし', fast: '速い人', human: '人並み' }
/** 人間らしさ（反応の遅れ）の、一言の説明（判断の間隔と、反応の遅れ。environment/human_like.py の値）。 */
export const REACTION_HINT: Record<string, string> = {
  none: '遅れなし。AIが、ほぼ即座に反応する',
  fast: '反応が速い人。0.1秒ごとに判断し、0.1秒遅れて反映される',
  human: '人並み。0.25秒ごとに判断し、0.3秒遅れて反映される',
}

/** 報酬の重み（画面に出す項目と、説明と、スライダーの範囲）。範囲は、サーバー側（jobs/runner.py の REWARD_RANGES）と同じ。 */
export interface RewardField { key: string; label: string; hint: string; min: number; max: number; step: number }
export const REWARD_FIELDS: RewardField[] = [
  { key: 'progress', label: '前に進む', hint: '大きいほど、前へ進むことを重く見る', min: 0, max: 3, step: 0.05 },
  { key: 'speed', label: '速さ', hint: '大きいほど、速く走ることを重く見る', min: 0, max: 1, step: 0.05 },
  { key: 'lateral', label: '道の真ん中', hint: '大きいほど、中心から外れないことを重く見る', min: 0, max: 2, step: 0.05 },
  { key: 'heading', label: '向き', hint: '大きいほど、進行方向を合わせることを重く見る', min: 0, max: 1, step: 0.05 },
  { key: 'smoothness', label: 'なめらかさ', hint: '大きいほど、急な操作を減らす', min: 0, max: 1, step: 0.05 },
  { key: 'time_cost', label: '時間の損', hint: '大きいほど、のんびりすることを嫌う', min: 0, max: 1, step: 0.05 },
  { key: 'idle_turn', label: 'その場の旋回の損', hint: '大きいほど、進まずに回り続けることを嫌う', min: 0, max: 1, step: 0.05 },
  { key: 'edge_proximity', label: '道の端に近づく損', hint: '大きいほど、道の端に近づくことを嫌う（コースアウトとは別）', min: 0, max: 1, step: 0.05 },
  { key: 'inner_proximity', label: 'カーブの内側に寄りすぎる損', hint: '大きいほど、カーブで内側に巻き込むことを嫌う', min: 0, max: 1, step: 0.05 },
  { key: 'racing_line', label: 'アウト・イン・アウト', hint: '大きいほど、入口で外・頂点で内・出口で外のラインを重く見る（0は道の真ん中）', min: 0, max: 1, step: 0.05 },
  { key: 'edge_start', label: '道の端の損が始まる位置', hint: '大きいほど、道の端の近くまで寄っても罰せられない', min: 0.3, max: 0.95, step: 0.05 },
]

/** コースの選び方（学習に使うコースの条件）。track_set は、サーバー側が受け付ける形（tests/test_course_choices.py で確認）。 */
export const COURSE_CHOICES: { id: string; label: string; hint: string; track_set: Record<string, unknown> }[] = [
  { id: 'normal', label: 'ふつう', hint: 'ゆるいカーブから、A4に収まるきついカーブまで', track_set: { difficulty: 'normal' } },
  { id: 'hard', label: '難しい', hint: '細い道・ヘアピン・左右カーブ', track_set: { difficulty: 'hard' } },
  { id: 'expert', label: '最難', hint: '鈴鹿風・長い直線とヘアピンの連続', track_set: { difficulty: 'expert' } },
]

/** 以前の選択肢（#338で「ふつう」にまとめた）。過去の学習の条件を、名前で見せるために残す。新しくは選べない。 */
export const OLD_COURSE_CHOICES: { id: string; label: string; track_set: Record<string, unknown> }[] = [
  { id: 'standard', label: '標準', track_set: { difficulty: 'standard' } },
  { id: 'easy', label: '易しい', track_set: { difficulty: 'easy' } },
  { id: 'a4-tight', label: 'A4に収まる細い道', track_set: { difficulty: 'standard', fit_a4: true, min_radius_ratio: 0.4 } },
]

/** 選び方のidを、今の選択肢のidにそろえる。以前の選択肢（易しい・標準・A4に収まる細い道）は、「ふつう」。知らないidは null。 */
export const currentCourseChoice = (id: string | undefined): string | null => {
  if (OLD_COURSE_CHOICES.some((c) => c.id === id)) return 'normal'
  return COURSE_CHOICES.find((c) => c.id === id)?.id ?? null
}

/** 既定と違う重み（画面で変えた項目）の数。数でない値（空欄など）は、数えない。 */
export const changedWeightCount = (weights: Record<string, number>, defaults: Record<string, number>): number =>
  REWARD_FIELDS.filter(({ key }) => Number.isFinite(weights[key]) && weights[key] !== defaults[key]).length

/** 閉じたままでも、今の状態が分かる一言。 */
export const weightsSummary = (weights: Record<string, number>, defaults: Record<string, number>): string => {
  const n = changedWeightCount(weights, defaults)
  return n === 0 ? '初期値のまま' : `${n}項目を変更`
}

export const formatWeight = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '—')

export interface Form {
  mode: string
  actionMode: string
  reaction: string
  weights: Record<string, number>
  course: string
  parent: string
}

/** 学習画面の、初めの設定（設定の初期値を読んだあと） */
export const defaultForm = (options: Options): Form => ({
  mode: 'quick', actionMode: 'discrete', reaction: 'none', weights: { ...options.reward_defaults }, course: 'normal', parent: '',
})

/**
 * 結果の「学習のコースの条件」から、この画面の「コースの選び方」を探す。合うものが無ければ null。
 * 画面で選べるのは、学習の依頼で作れる3種類だけ。コマンドで学習した結果の条件（富士風など）は、合わない。
 */
const courseChoiceFor = (cc: Run['course_conditions']): string | null => {
  if (!cc || typeof cc === 'string') return null
  if (cc.shape === 'normal') return 'normal'
  if (cc.shape === 'tough') return 'hard'
  if (cc.shape === 'suzuka_like') return 'expert'
  if (cc.shape === 'any' && cc.fit_a4 && cc.min_radius_ratio != null && Math.abs(cc.min_radius_ratio - 0.4) < 1e-6) return 'normal'
  return null
}

/** 結果の「コースの選び方」（今の選択肢のid）。設定の引き継ぎと、結果どうしの比較（#335）で、同じ扱いにする。分からなければ null。 */
export const courseChoiceOfRun = (run: Run): string | null =>
  currentCourseChoice(run.course_choice) ?? courseChoiceFor(run.course_conditions) // クラウド学習の結果は、選んだidを持っている

/** 学習の量（ステップ数）に合う「量」の種類。ぴったり無ければ、いちばん近いもの（近似したかも返す）。 */
function modeFor(steps: number | undefined, modes: Record<string, number>, fallback: string): { mode: string; approx: boolean } {
  if (steps == null) return { mode: fallback, approx: false }
  const entries = Object.entries(modes)
  const exact = entries.find(([, n]) => n === steps)
  if (exact) return { mode: exact[0], approx: false }
  const nearest = [...entries].sort((a, b) => Math.abs(a[1] - steps) - Math.abs(b[1] - steps))[0]
  return { mode: nearest ? nearest[0] : fallback, approx: true }
}

export interface FormFromRun { form: Form; notes: string[] }

const MISSING = (label: string) => `${label}: 保存されていないため、既定の値です`
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** 学習の量。ぴったり無ければ近い種類にして、その旨を返す。 */
function applySteps(form: Form, run: Run, options: Options): string | null {
  if (run.timesteps == null) return MISSING('学習の量')
  const { mode, approx } = modeFor(run.timesteps, options.modes, form.mode)
  form.mode = mode
  return approx ? `学習の量: 元は ${run.timesteps.toLocaleString('ja-JP')} ステップ。近い「${MODE_LABEL[mode] ?? mode}」にしました` : null
}

/** 操作のしかた・人間並みの反応。選べる値のときだけ入れ、無ければ既定のまま。 */
function applyChoices(form: Form, run: Run, options: Options): string[] {
  const notes: string[] = []
  if (run.action_mode && options.action_modes.includes(run.action_mode)) form.actionMode = run.action_mode
  else notes.push(MISSING('操作のしかた'))
  if (run.reaction && options.reactions.includes(run.reaction)) form.reaction = run.reaction
  else notes.push(MISSING('人間並みの反応'))
  return notes
}

function applyWeights(form: Form, run: Run): string | null {
  if (!run.reward_config) return MISSING('報酬の重み')
  for (const { key } of REWARD_FIELDS) {
    const v = run.reward_config[key]
    if (isFiniteNumber(v)) form.weights[key] = v
  }
  return null
}

function applyCourse(form: Form, run: Run): string | null {
  const choice = courseChoiceOfRun(run)
  if (choice) {
    form.course = choice
    return null
  }
  if (!run.course_conditions) return MISSING('コースの選び方')
  const label = COURSE_CHOICES.find((c) => c.id === form.course)?.label ?? form.course
  return `コースの選び方: 元の条件（${courseConditionText(run.course_conditions)}）は、この画面で選べないため、既定の「${label}」にしました`
}

/**
 * 結果（学習したモデル）と同じ設定の入力を作る（#234）。続きの学習は選ばない（同じ設定で、新しく学習する）。
 * 保存されていない項目・この画面で選べない項目は、既定の値のままにして、その旨を notes に入れる。
 */
export function formFromRun(run: Run, options: Options): FormFromRun {
  const form = defaultForm(options)
  const notes = [
    applySteps(form, run, options),
    ...applyChoices(form, run, options),
    applyWeights(form, run),
    applyCourse(form, run),
    run.hyperparameters ? '学習率などの細かい設定: この画面では変えられないため、既定の値で学習します' : null,
  ].filter((n): n is string => n != null)
  return { form, notes }
}

export type FormSection = 'mode' | 'action' | 'course' | 'parent' | 'weights' | 'reaction'
export interface FormDiff { section: FormSection; label: string }

/** 既定の設定との差分（#485）。引き継ぎ直後にモーダルを開かなくても分かるよう、短いチップ文にする */
export function diffFromDefault(form: Form, options: Options): FormDiff[] {
  const def = defaultForm(options)
  const diffs: FormDiff[] = []
  if (form.mode !== def.mode) diffs.push({ section: 'mode', label: `学習の量: ${MODE_LABEL[form.mode] ?? form.mode}` })
  if (form.actionMode !== def.actionMode) diffs.push({ section: 'action', label: `操作のしかた: ${ACTION_LABEL[form.actionMode] ?? form.actionMode}` })
  if (form.course !== def.course) diffs.push({ section: 'course', label: `コース: ${COURSE_CHOICES.find((c) => c.id === form.course)?.label ?? form.course}` })
  if (form.parent) diffs.push({ section: 'parent', label: '続きから学習する' })
  const changed = REWARD_FIELDS.filter(({ key }) => Number.isFinite(form.weights[key]) && form.weights[key] !== options.reward_defaults[key]).map(({ label }) => label)
  if (changed.length > 0) diffs.push({ section: 'weights', label: `報酬の重み: ${changed.join('・')}` })
  if (form.reaction !== def.reaction) diffs.push({ section: 'reaction', label: `人間らしさ: ${REACTION_LABEL[form.reaction] ?? form.reaction}` })
  return diffs
}

const sameTrackSet = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => {
  const ka = Object.keys(a).sort((x, y) => x.localeCompare(y))
  const kb = Object.keys(b).sort((x, y) => x.localeCompare(y))
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
}

/** 学習の依頼のコース条件に対応する、今の選択肢のid（以前の選択肢は「ふつう」）。合わなければ null */
export function courseChoiceOfTrackSet(trackSet: Record<string, unknown>): string | null {
  const hit = [...COURSE_CHOICES, ...OLD_COURSE_CHOICES].find((c) => sameTrackSet(c.track_set, trackSet))
  return hit ? currentCourseChoice(hit.id) : null
}

/** 続き学習の候補に出すコース名（#484）。以前の選択肢は当時の名前、知らない条件はその旨 */
export function courseLabelOfJob(job: Job): string {
  const hit = [...COURSE_CHOICES, ...OLD_COURSE_CHOICES].find((c) => sameTrackSet(c.track_set, job.track_set))
  return hit?.label ?? 'コース条件は記録なし'
}

/**
 * 固定コースの集計。現在の版（v9）は、走行履歴の表と同じ5コースで数える（#632）。
 * 以前の学習の記録は、オーバルを含めて数えてあるため、コースごとのタイムから数え直す。タイム自体は、変えない。
 */
export function countedFixed(e: Evaluation | null | undefined): FixedSummary | undefined {
  const f = e?.fixed
  if (!f || e.version !== DEFAULT_VERSION || !MAIN_EXCLUDED_COURSES.some((id) => id in f.lap_times)) return f
  const times = Object.entries(f.lap_times).filter(([id]) => !MAIN_EXCLUDED_COURSES.includes(id)).map(([, t]) => t)
  return { ...f, ...countTimes(times), courses: times.length }
}

/** 完了した学習の中で、固定コース合計がいちばん速いもののid（#484）。合計が無いものは対象外 */
export function bestJobId(jobs: Job[]): string | null {
  let best: Job | null = null
  let bestTotal = Infinity
  for (const j of jobs) {
    const total = countedFixed(j.evaluation_result)?.total_time
    if (j.status !== 'COMPLETED' || total == null) continue
    if (!best || total < bestTotal) {
      best = j
      bestTotal = total
    }
  }
  return best?.training_id ?? null
}

/** 自分の完了した学習と同じ設定の入力を作る（#484「この設定を使う」）。続きの元は選ばない */
export function formFromJob(job: Job, options: Options): Form {
  const form = defaultForm(options)
  const cfg = job.training_config
  form.mode = modeFor(cfg.timesteps, options.modes, form.mode).mode
  if (options.action_modes.includes(cfg.action_mode)) form.actionMode = cfg.action_mode
  if (options.reactions.includes(cfg.reaction)) form.reaction = cfg.reaction
  for (const { key } of REWARD_FIELDS) {
    const v = job.reward_config[key]
    if (isFiniteNumber(v)) form.weights[key] = v
  }
  form.course = courseChoiceOfTrackSet(job.track_set) ?? form.course
  if (isLookaheadMode(form.actionMode)) form.reaction = 'none'
  return form
}

export function buildRequest(f: Form, defaults: Record<string, number>): TrainingRequest {
  // 既定と違う重みだけを送る（既定のままなら、サーバーの既定に任せる）
  const reward: Record<string, number> = {}
  for (const { key } of REWARD_FIELDS) {
    const v = f.weights[key]
    if (typeof v === 'number' && Number.isFinite(v) && v !== defaults[key]) reward[key] = v
  }
  const choice = COURSE_CHOICES.find((c) => c.id === f.course) ?? COURSE_CHOICES[0]
  return {
    training_config: { mode: f.mode, action_mode: f.actionMode, reaction: f.reaction },
    reward_config: reward,
    track_set: choice.track_set,
    ...(f.parent ? { parent_model_id: f.parent } : {}),
  }
}

/** 見積もりの表示（円ではなくドル。小さい金額は、桁を保つ）。 */
export function formatCost(usd: number): string {
  return usd < 0.001 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`
}

export function formatSeconds(s: number): string {
  if (s < 90) return `約${Math.round(s)}秒`
  return `約${Math.round(s / 60)}分`
}

/** 固定コースの合計タイムと、完走数の見出し。 */
export function summaryLine(e: Evaluation | null): string {
  const f = countedFixed(e)
  if (!f) return '結果を計測中です'
  return f.total_time == null ? `完走 ${f.completed}/${f.courses}` : `合計 ${f.total_time.toFixed(1)} 秒（完走 ${f.completed}/${f.courses}）`
}

/** 学習の依頼の、設定の要約（一覧の1行）。 */
export function configLine(j: Job): string {
  const tc = j.training_config
  return `${tc.timesteps.toLocaleString('ja-JP')}ステップ ／ ${ACTION_LABEL[tc.action_mode] ?? tc.action_mode}`
}
