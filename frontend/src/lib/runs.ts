import type { Run } from './types'

// 学習結果の一覧（#140）の、並べ替え・基準との比較・パラメータの読みやすい表示。

// 報酬の重みの初期値。toio_racer/environment/reward.py の RewardConfig と同じ（tests/test_frontend_defaults.py が、ずれを見張る）
export const DEFAULT_REWARD: Record<string, number> = {
  progress: 1.0,
  speed: 0.1,
  lateral: 0.5,
  heading: 0.2,
  smoothness: 0.1,
  off_track_penalty: -100.0,
  finish_bonus: 100.0,
  respawn_time_loss: 10.0,
  time_cost: 0.1,
  idle_turn: 0.3,
  edge_proximity: 0.3,
  inner_proximity: 0.5,
  racing_line: 0.0,
  edge_start: 0.6,
}

export const REWARD_LABELS: Record<string, string> = {
  progress: '前進',
  speed: '速度',
  lateral: '中心線からのずれ',
  heading: '向きのずれ',
  smoothness: '操作の変化',
  off_track_penalty: 'コースアウトの減点',
  finish_bonus: '完走ボーナス',
  respawn_time_loss: '再開の時間のロス（1秒あたり）',
  time_cost: '時間の減点',
  idle_turn: '前に進まない旋回の減点',
  edge_proximity: '境界に近づく減点',
  inner_proximity: 'カーブの内側に寄りすぎる減点',
  racing_line: 'アウト・イン・アウトの強さ',
  edge_start: '境界接近の減点が始まる位置',
}

// この項目が無い古い結果は、0として読む（reward.py の説明どおり）
const MISSING_AS_ZERO = new Set(['time_cost', 'idle_turn', 'edge_proximity', 'inner_proximity', 'racing_line'])

export interface RewardRow {
  key: string
  label: string
  value: number
  initial: number
  changed: boolean
}

export function rewardRows(config?: Record<string, number>): RewardRow[] {
  return Object.keys(REWARD_LABELS).map((key) => {
    const initial = DEFAULT_REWARD[key]
    const value = config?.[key] ?? (MISSING_AS_ZERO.has(key) ? 0 : initial)
    return { key, label: REWARD_LABELS[key], value, initial, changed: value !== initial }
  })
}

/** 表の並べ替え（#236）。col は 'name'（モデル）・'created'（日時）・'total'（合計）・コースid。見出しのタップで切り替える */
export type SortDir = 'asc' | 'desc'
export interface TableSort {
  col: string
  dir: SortDir
}

/** 初めは、合計が速い順 */
export const DEFAULT_SORT: TableSort = { col: 'total', dir: 'asc' }

const isAllDone = (r: Run) => r.summary.completed === (r.summary.courses ?? r.summary.completed) && r.summary.total_time != null

/** 並べ替えに使う値。タイムが無い（全コースを完走していない・計っていない）ときは null */
function sortValue(r: Run, col: string): string | number | null {
  if (col === 'name') return r.name
  if (col === 'created') return r.created || null // 日時（#341）。文字列のまま比べられるISO形式。空・無いときは null（#374。向きに関わらず末尾）
  if (col === 'total') return isAllDone(r) ? (r.summary.total_time as number) : null
  return r.summary.lap_times?.[col] ?? null
}

/** 並べ替える（元の配列は変えない）。値が無いものは、向きに関わらず、末尾。同じ値は、新しい順 */
export function sortTable(runs: Run[], { col, dir }: TableSort): Run[] {
  const sign = dir === 'asc' ? 1 : -1
  return runs.slice().sort((a, b) => {
    const x = sortValue(a, col), y = sortValue(b, col)
    if (x == null && y == null) return b.created.localeCompare(a.created)
    if (x == null) return 1 // 値が無いものは、向きに関わらず、末尾
    if (y == null) return -1
    const c = typeof x === 'string' ? x.localeCompare(y as string, 'ja') : x - (y as number)
    return c * sign || b.created.localeCompare(a.created)
  })
}

/** 見出しをタップしたときの次の並べ替え。同じ列なら向きを逆に、違う列なら、その列の昇順（タイムは速い順）。日時は、最新順（降順）から始める（#341） */
export function nextSort(cur: TableSort, col: string): TableSort {
  if (cur.col === col) return { col, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
  return { col, dir: col === 'created' ? 'desc' : 'asc' }
}

/** 並べ替えに使える列か（モデル・日時・合計・その版のコース） */
export const isSortCol = (col: string, courseIds: string[]): boolean => col === 'name' || col === 'created' || col === 'total' || courseIds.includes(col)

/** アドレスの ?sort=&dir= から読む。courseIds を渡すと、その版にない列は、既定にする。向きが無効なときは昇順 */
export function parseSort(params: URLSearchParams, courseIds?: string[]): TableSort {
  const col = params.get('sort')
  if (!col || (courseIds && !isSortCol(col, courseIds))) return DEFAULT_SORT
  return { col, dir: params.get('dir') === 'desc' ? 'desc' : 'asc' }
}

/** アドレスに足す文字（既定のときは、足さない） */
export function sortQuery(s: TableSort): string {
  return s.col === DEFAULT_SORT.col && s.dir === DEFAULT_SORT.dir ? '' : `&sort=${encodeURIComponent(s.col)}&dir=${s.dir}`
}

/** 比べる基準（Pure Pursuit）。同じ操作方式のものを選ぶ。 */
// 規則からの修正を学習する操作（残差）の基準は、規則そのもの（先読み距離と目標速度を規則で決める基準）と、同じ走りになる
const BASELINE_MODE: Record<string, string> = { lookahead_speed_residual: 'lookahead_speed' }

export function baselineFor(run: Run, runs: Run[]): Run | undefined {
  const own = run.action_mode ?? 'continuous'
  const mode = BASELINE_MODE[own] ?? own
  return runs.find((r) => r.kind === 'pure_pursuit' && (r.action_mode ?? 'continuous') === mode)
}

/** 基準の何倍か（どちらも全コース完走のときだけ）。 */
export function slowdown(run: Run, base?: Run): number | null {
  if (!base || run.kind === 'pure_pursuit' || !isAllDone(run) || !isAllDone(base)) return null
  return (run.summary.total_time as number) / (base.summary.total_time as number)
}

export interface Comparison {
  diff: number // 基準との差［秒］。負なら、基準より速い
  improvement: number // 基準に対する改善率。正なら、基準より速い（(基準 − この結果) ÷ 基準）
}

/**
 * 基準（Pure Pursuit）との比較（#175）。基準そのもの・未完走・基準が無い・基準が未完走のときは、比べない（null）。
 * ``courseId`` があれば、そのコースのタイム、無ければ、全コース完走のときの合計で比べる。
 * 基準は、同じ版・同じ操作方式のものだけ（``baselineFor``）。評価条件が違うものは、比べない。
 */
export function compareWithBaseline(run: Run, base: Run | undefined, courseId?: string): Comparison | null {
  if (!base || run.id === base.id || run.kind === 'pure_pursuit') return null
  let t: number | null | undefined
  let b: number | null | undefined
  if (courseId) {
    t = run.summary.lap_times?.[courseId]
    b = base.summary.lap_times?.[courseId]
  } else {
    t = isAllDone(run) ? run.summary.total_time : null
    b = isAllDone(base) ? base.summary.total_time : null
  }
  if (t == null || b == null || b <= 0) return null
  return { diff: t - b, improvement: (b - t) / b }
}

/** 基準との差の色分け。基準より速い（差が0以下）なら faster、遅いなら slower。基準が無ければ、付けない */
export const comparisonClass = (cmp: { diff: number } | null | undefined): string => {
  if (!cmp) return ''
  return cmp.diff <= 0 ? ' faster' : ' slower'
}

/** 比較の表示。例: 「−3.00 秒（28.6%速い）」「+4.00 秒（40.0%遅い）」。 */
export function formatComparison(c: Comparison | null): string {
  if (!c) return '—'
  const sign = c.diff <= 0 ? '−' : '+'
  const pct = `${Math.abs(c.improvement * 100).toFixed(1)}%${c.improvement >= 0 ? '速い' : '遅い'}`
  return `${sign}${Math.abs(c.diff).toFixed(2)} 秒（${pct}）`
}

export type KindFilter = 'all' | 'ppo' | 'pure_pursuit' | 'adaptive_pure_pursuit' | 'mine'
export const KIND_FILTER_LABELS: Record<KindFilter, string> = { all: '全て', ppo: 'AI', pure_pursuit: '基準', adaptive_pure_pursuit: '先読み調整', mine: '自分の学習' }

/** 種類で絞る（比べる基準は、絞る前の全体から選ぶ。絞っても、比較は消えない）。 */
export const filterByKind = (runs: Run[], kind: KindFilter): Run[] => {
  if (kind === 'all') return runs
  if (kind === 'mine') return runs.filter((r) => r.cloud) // 自分のクラウド学習（#250）。AIにも含まれる
  return runs.filter((r) => r.kind === kind)
}

/** 結果の種別。ppo=学習したAI、pure_pursuit=基準、adaptive_pure_pursuit=先読みを動的に変える制御（第三の種別。#171）。 */
export const KIND_LABELS: Record<string, string> = { ppo: 'AI', pure_pursuit: '基準', adaptive_pure_pursuit: '先読み調整' }
export const kindLabel = (run: Run): string => KIND_LABELS[run.kind] ?? run.kind

export const CONTROLLER_LABELS: Record<string, string> = {
  lookahead_max: '先読みの上限',
  curve_gain: '曲がりへの反応',
  bend_window: '曲がりを見る範囲',
  speed_ratio: '目標速度（最高速度に対する割合）',
  curve_slowdown: '曲がりでの減速の強さ',
  brake_window: '先のカーブを見て減速する距離',
}

const ACTION_NAMES: Record<string, string> = { discrete: '選択式', lookahead: '先読み距離を学習', lookahead_speed: '先読み距離と目標速度を学習', lookahead_speed_residual: '規則の修正を学習' }
export const actionLabel = (run: Run): string => ACTION_NAMES[run.action_mode ?? ''] ?? '連続値'

export const reactionLabel = (run: Run): string => (!run.reaction || run.reaction === 'none' ? 'なし' : run.reaction)

const SHAPE_LABELS: Record<string, string> = { fuji_like: '富士風', random: 'ランダム' }

export function courseConditionText(cc: Run['course_conditions']): string {
  if (!cc) return '（記録なし）'
  if (typeof cc === 'string') return cc
  const parts: string[] = []
  if (cc.shape) parts.push(SHAPE_LABELS[cc.shape] ?? cc.shape)
  if (cc.width) parts.push(`道幅 ${cc.width.join('〜')}`)
  if (cc.min_radius_ratio != null) parts.push(`曲がりの下限 ${cc.min_radius_ratio}`)
  if (cc.fit_a4) parts.push('A4に収める')
  return parts.join('、') || '（記録なし）'
}

/** 続きから学習した元のモデル名。保存先の名前の末尾が、結果のIDと一致するものを探す。 */
export function resumeLabel(run: Run, runs: Run[]): string {
  if (!run.resume_from) return '新規（ゼロから）'
  const dir = run.resume_from.split('/').filter(Boolean).slice(-2, -1)[0] ?? ''
  const src = dir ? runs.find((r) => r.id === dir || r.id.endsWith(`-${dir}`)) : undefined
  return src ? src.name : dir || '（記録なし）'
}

export function durationText(seconds?: number): string {
  if (seconds == null) return '（記録なし）'
  if (seconds < 90) return `${Math.round(seconds)}秒`
  return `${Math.floor(seconds / 60)}分${Math.round(seconds % 60)}秒`
}

// 学習のパラメータの既定値。画面では変えられない。toio_racer/learning/train.py の train と同じ（tests/test_frontend_defaults.py が、ずれを見張る）
export const DEFAULT_HYPERPARAMETERS: Record<string, number> = {
  learning_rate: 0.0003,
  batch_size: 256,
  n_steps: 512,
  gamma: 0.99,
  ent_coef: 0.0,
}

export const HYPER_LABELS: Record<string, string> = {
  learning_rate: '学習率',
  batch_size: 'バッチの大きさ',
  n_steps: '1回に集めるステップ',
  gamma: '将来の報酬の重み（gamma）',
  ent_coef: '探索の強さ（entropy）',
}
