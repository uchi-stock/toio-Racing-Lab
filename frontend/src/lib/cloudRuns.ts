import { formatJst } from './format'
import { ARCHIVE_VERSION, parseVersion, type Version } from './query'
import { DEFAULT_HYPERPARAMETERS } from './runs'
import { COURSE_CHOICES, OLD_COURSE_CHOICES, countedFixed, type Job } from './training'
import type { Run } from './types'

// 自分のクラウド学習（学習画面の「学習の結果」）を、走行結果の表の行（Run）に変える（#250）。
// 評価は、固定コースのベンチマークと同じ版・同じ条件で行われているので、同じ表で、基準や他のモデルと比べられる。

export const CLOUD_PREFIX = 'cloud-'
export const isCloudId = (id: string): boolean => id.startsWith(CLOUD_PREFIX)

const sameSet = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => {
  const ka = Object.keys(a).sort((x, y) => x.localeCompare(y))
  const kb = Object.keys(b).sort((x, y) => x.localeCompare(y))
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
}

/** その学習を計測した、固定コースの版。過去の学習は、前の版（教習所を含むv7など）で計測してある（#339）。版の記録が無いものは、v8より前の学習 */
export const jobVersion = (job: Job): Version => parseVersion(job.evaluation_result?.version ?? ARCHIVE_VERSION)

/** 依頼で指定した学習のパラメータ（学習率など）。画面からの学習は指定しないので、無い */
function hyperparametersOf(cfg: Job['training_config']): Record<string, number> | undefined {
  const given = Object.keys(DEFAULT_HYPERPARAMETERS).filter((k) => typeof cfg[k] === 'number').map((k) => [k, cfg[k] as number])
  return given.length > 0 ? Object.fromEntries(given) : undefined
}

/** 学習の依頼の「コースの条件」（track_set）から、学習画面の「コースの選び方」を探す。順序は問わない。以前の選択肢の学習は、そのときの名前で見せる（#338）。 */
const courseChoiceOf = (trackSet: Record<string, unknown>) => [...COURSE_CHOICES, ...OLD_COURSE_CHOICES].find((c) => sameSet(c.track_set, trackSet))

/** 表に出す名前。例: 「自分の学習 12-22 21:48」（日本時間。年と「(JST)」は、省く） */
const nameOf = (job: Job): string => `自分の学習 ${formatJst(job.created_at, false).replace(' (JST)', '').slice(5)}`

/**
 * 学習のジョブを、表の行にする。完了して、固定コースの評価がある学習だけ。
 * ``version`` があれば、その版で評価されたものだけ（比べられる条件のため）。null なら、版は問わない（設定の引き継ぎ用）。
 */
export function jobToRun(job: Job, version: Version | null): Run | null {
  const e = job.evaluation_result
  const fixed = countedFixed(e)
  if (job.status !== 'COMPLETED' || !e || !fixed) return null
  if (version && e.version !== version) return null
  const choice = courseChoiceOf(job.track_set)
  const cfg = job.training_config
  return {
    id: CLOUD_PREFIX + job.training_id,
    name: nameOf(job),
    kind: 'ppo',
    cloud: true,
    created: job.created_at,
    summary: {
      completed: fixed.completed, courses: fixed.courses, total_time: fixed.total_time,
      lap_times: fixed.lap_times, respawns: fixed.respawns,
    },
    action_mode: cfg.action_mode,
    reaction: cfg.reaction,
    timesteps: cfg.timesteps,
    seed: cfg.seed,
    train_seconds: e.train_seconds,
    reward_config: job.reward_config,
    hyperparameters: hyperparametersOf(cfg),
    course_choice: choice?.id,
    course_conditions: choice?.label,
    resume_from: job.parent_model_id ? `cloud/${job.parent_model_id}/model.zip` : undefined, // 続きの元は、名前の末尾（学習のid）で探す
    validation: e.validation,
  }
}

/** 表に並べる、自分のクラウド学習（その版のもの）。 */
export const cloudRunsFor = (jobs: Job[], version: Version): Run[] =>
  jobs.map((j) => jobToRun(j, version)).filter((r): r is Run => r != null)
