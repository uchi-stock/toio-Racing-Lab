import { jobToRun, jobVersion } from './cloudRuns'
import { PREVIOUS_VERSION, DEFAULT_VERSION, type Version } from './query'
import { DEFAULT_HYPERPARAMETERS, DEFAULT_REWARD } from './runs'
import { OLD_COURSE_CHOICES, REWARD_FIELDS, courseChoiceOfRun, type Form, type Job, type Options } from './training'
import type { Run } from './types'

// 学習を始める前に、似た過去の結果を探す（#335）。比べるのは、学習画面のフォームの項目だけ。種（seed）は、比べない。

/** 出す件数の上限 */
export const SIMILAR_LIMIT = 3
/** 「近い」とみなす、学習の量の比の上限。隣の量（クイックと標準、標準とじっくり）までが入る */
export const MAX_STEPS_RATIO = 5
/** 「近い」とみなす、報酬の重みのずれの合計の上限。1が、スライダー1本の端から端まで */
export const MAX_WEIGHT_GAP = 1
/** 量・重み以外の項目（反応の遅れなど）が違うとき、1つごとに足す遠さ */
const OTHER_GAP = 0.5

/** 比べる相手。version は、結果の詳細を開ける、固定コースの版（記録が無ければ null） */
export interface Candidate {
  run: Run
  version: Version | null
}
export interface SimilarRun extends Candidate {
  distance: number
  differences: string[] // 違う項目の名前。空なら、全く同じ設定
}
export interface SimilarResult {
  similar: SimilarRun[] // 近い順。最大 SIMILAR_LIMIT 件
  same: SimilarRun | null // 全く同じ設定の結果（いちばん新しいもの）
  excluded: number // 設定の記録が足りず、比べられない結果の数
}

/** 自分のクラウド学習のうち、完了して、タイムがあるもの */
export const cloudCandidates = (jobs: Job[]): Candidate[] =>
  jobs.flatMap((job) => {
    const run = jobToRun(job, null)
    return run ? [{ run, version: job.evaluation_result?.version ? jobVersion(job) : null }] : []
  })

/** 公開している結果。今の版で計測していないもの（#339）は、1つ前の版で計測した結果を使う */
export function publishedCandidates(current: Run[], archive: Run[]): Candidate[] {
  const byId = new Map<string, Candidate>(archive.map((run) => [run.id, { run, version: PREVIOUS_VERSION }]))
  for (const run of current) {
    if (!run.unmeasured || !byId.has(run.id)) byId.set(run.id, { run, version: DEFAULT_VERSION })
  }
  return [...byId.values()]
}

interface Settings {
  steps: number
  actionMode: string
  reaction: string
  course: string | null // 今の選択肢に無いコース（富士風など）は null
  weights: Record<string, number>
  fixedChanged: boolean // 画面で変えられない設定（学習率・コースアウトの減点など）が、既定と違うか。画面からの学習は、いつも既定
}

const FIXED_REWARDS = Object.keys(DEFAULT_REWARD).filter((k) => !REWARD_FIELDS.some((f) => f.key === k))

/** keys の値が全てそろっていれば返す。1つでも無ければ null（比べられない） */
function pickAll(keys: string[], values: Record<string, number>): Record<string, number> | null {
  const picked = keys.map((k) => [k, values[k]] as const)
  return picked.every(([, v]) => Number.isFinite(v)) ? Object.fromEntries(picked) : null
}

/** 結果の設定。保存されていない項目があれば null。クラウド学習は、既定と違う値だけを保存しているので、無い値は既定で補う */
function settingsOf(run: Run, defaults: Record<string, number>): Settings | null {
  const { timesteps, action_mode: actionMode, reaction } = run
  if (timesteps == null || !actionMode || !reaction) return null
  const course = courseChoiceOfRun(run)
  if (course == null && !run.course_conditions) return null
  const weights = pickAll(REWARD_FIELDS.map((f) => f.key), { ...(run.cloud ? defaults : {}), ...run.reward_config })
  const hyper = pickAll(Object.keys(DEFAULT_HYPERPARAMETERS), { ...(run.cloud ? DEFAULT_HYPERPARAMETERS : {}), ...run.hyperparameters })
  if (!weights || !hyper) return null
  const fixedChanged = Object.entries(DEFAULT_HYPERPARAMETERS).some(([k, v]) => hyper[k] !== v)
    || FIXED_REWARDS.some((k) => (run.reward_config?.[k] ?? DEFAULT_REWARD[k]) !== DEFAULT_REWARD[k])
  return { steps: timesteps, actionMode, reaction, course, weights, fixedChanged }
}

/** フォームの重み。数でない値は、依頼と同じく、既定にする */
const formWeights = (form: Form, defaults: Record<string, number>): Record<string, number> =>
  Object.fromEntries(REWARD_FIELDS.map(({ key }) => [key, Number.isFinite(form.weights[key]) ? form.weights[key] : defaults[key]]))

/** 重みのずれの合計。画面の刻みで丸めてから、スライダーの幅で割る */
function weightGap(a: Record<string, number>, b: Record<string, number>): number {
  return REWARD_FIELDS.reduce((sum, { key, min, max, step }) => {
    const ticks = Math.abs(Math.round(a[key] / step) - Math.round(b[key] / step))
    return sum + (ticks * step) / (max - min)
  }, 0)
}

/** 以前のコースの選択肢（易しいなど）で学習した結果の、当時の名前。「ふつう」として比べるが（#338）、条件は少し違うので、画面に添える */
export const oldCourseLabel = (run: Run): string | null => OLD_COURSE_CHOICES.find((c) => c.id === run.course_choice)?.label ?? null

const sameParent = (form: Form, run: Run): boolean =>
  form.parent ? run.resume_from === `cloud/${form.parent}/model.zip` : !run.resume_from

/** フォームと結果の近さ。操作のしかた・コースが違う、または、量・重みの差が大きいときは null（近くない） */
function compare(form: Form, steps: number, weights: Record<string, number>, candidate: Candidate, s: Settings): SimilarRun | null {
  if (s.actionMode !== form.actionMode || s.course !== form.course) return null
  const ratio = Math.max(s.steps / steps, steps / s.steps)
  const gap = weightGap(weights, s.weights)
  if (ratio > MAX_STEPS_RATIO || gap > MAX_WEIGHT_GAP + 1e-9) return null
  const others = [
    s.reaction !== form.reaction && '人間らしさ',
    s.fixedChanged && '画面で変えられない設定（学習率など）',
    !sameParent(form, candidate.run) && '続きの元',
  ].filter((d): d is string => d !== false)
  return {
    ...candidate,
    distance: Math.log(ratio) / Math.log(MAX_STEPS_RATIO) + gap + others.length * OTHER_GAP,
    differences: [...(ratio === 1 ? [] : ['学習の量']), ...(gap === 0 ? [] : ['報酬の重み']), ...others],
  }
}

/** フォームの設定に近い、過去の学習の結果を探す。学習していないもの（基準の Pure Pursuit など）は、設定が無いので対象外 */
export function findSimilarRuns(form: Form, options: Options, candidates: Candidate[]): SimilarResult {
  const steps = options.modes[form.mode]
  const weights = formWeights(form, options.reward_defaults)
  const found: SimilarRun[] = []
  let excluded = 0
  for (const c of candidates) {
    if (c.run.kind !== 'ppo') continue
    const settings = settingsOf(c.run, options.reward_defaults)
    if (!settings) {
      excluded += 1
      continue
    }
    const hit = compare(form, steps, weights, c, settings)
    if (hit) found.push(hit)
  }
  found.sort((a, b) => a.distance - b.distance || b.run.created.localeCompare(a.run.created))
  return { similar: found.slice(0, SIMILAR_LIMIT), same: found.find((r) => r.differences.length === 0) ?? null, excluded }
}
