import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authConfig, readSession } from './lib/auth'
import { jobVersion } from './lib/cloudRuns'
import { loadCatalog, loadMergedCatalog, loadPlayableCatalog, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { DEFAULT_VERSION, type Version } from './lib/query'
import { formatTime, shortCourseLabel } from './lib/results'
import {
  ApiError, STATUS_LABEL, buildRequest, configLine, defaultForm,
  formatCost, formatSeconds, isActive, isLookaheadMode, summaryLine, trainingApi, type Estimate, type Form, type Job, type Limits, type Options,
} from './lib/training'
import type { Laps } from './lib/types'
import { RequireLogin, useSession } from './LoginButton'
import ReplayPlayer from './ReplayPlayer'
import Shell from './Shell'
import { CourseCards, ModePicker, ReactionPanel, WeightsPanel } from './TrainForm'
import { TrainGuide } from './TrainGuide'
import { ImportedNotice, useImportedSettings } from './TrainImport'
import { SimilarRuns } from './TrainSimilar'

const POLL_MS = 5000

/** 学習画面。設定して学習を始め、しばらく待つと、固定コースのタイムが出る。「シミュレーター」で、走りを再生できる。 */
/** APIを呼ぶときに、その時点のログインのトークンを読む（保存された値から。期限切れなら null） */
const sessionToken = () => readSession()?.token ?? null

/** 結果カードの「シミュレーター」ボタンの文字。開いていれば閉じる、読み込み中ならその旨 */
const simLabel = (open: boolean, loading: boolean) => {
  if (open) return 'シミュレーターを閉じる'
  return loading ? '読み込み中…' : 'シミュレーター'
}

export default function Train() {
  const session = useSession()
  return (
    <Shell active="train">
      <div className="title-row" id="train-guide">
        <h2>学習</h2>
        {session && <TrainGuide />}
      </div>
      <RequireLogin what="学習">
        <TrainBody />
      </RequireLogin>
    </Shell>
  )
}

type JobCatalog = { table: Catalog; sim: Catalog }
type Catalogs = Partial<Record<Version, JobCatalog>>

/** 学習の結果の表示に使う、固定コースの形。計測した版ごとに読む */
function useCatalogs(jobs: Job[]): Catalogs {
  const [catalogs, setCatalogs] = useState<Catalogs>({})
  const needed = [...new Set(jobs.filter((j) => j.evaluation_result).map(jobVersion))].join(',')
  useEffect(() => {
    let alive = true
    for (const v of needed.split(',').filter(Boolean) as Version[]) {
      // 現在の版は、表は走行履歴と同じ全パターン、シミュレーターはプレビューと同じ3本（#476）
      const load = v === DEFAULT_VERSION
        ? Promise.all([loadMergedCatalog(), loadPlayableCatalog(v)]).then(([table, sim]) => ({ table, sim }))
        : loadCatalog(v).then((c) => ({ table: c, sim: c }))
      load.then((c) => alive && setCatalogs((m) => ({ ...m, [v]: c }))).catch(console.error)
    }
    return () => {
      alive = false
    }
  }, [needed])
  return catalogs
}

/** 学習画面の、通信と状態。初期値・一覧を読み、終わっていない学習があるあいだ取り直し、設定が変わったら概算を取り直す */
function useTrainingData(api: ReturnType<typeof trainingApi> | null, session: unknown) {
  const [options, setOptions] = useState<Options | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [limits, setLimits] = useState<Limits | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [message, setMessage] = useState('')

  const handleError = useCallback((e: unknown) => setMessage(e instanceof ApiError ? e.message : '学習の操作に失敗しました'), [])

  // 画面の初期値（設定・今日の残り）と、自分の学習の一覧
  useEffect(() => {
    if (!api || !session) return
    let alive = true
    Promise.all([api.options(), api.list()])
      .then(([o, l]) => {
        if (!alive) return
        setOptions(o)
        setLimits(o.limits)
        setJobs(l.trainings)
        setForm((f) => f ?? defaultForm(o))
      })
      .catch((e) => alive && handleError(e))
    return () => {
      alive = false
    }
  }, [api, session, handleError])

  // 終わっていない学習があるあいだ、結果を取り直す（アプリを開いたままでも、閉じても、学習は続く）
  const active = jobs.some((j) => isActive(j.status))
  useEffect(() => {
    if (!api || !active) return
    const id = setInterval(() => {
      api.list().then((l) => { setJobs(l.trainings); setLimits(l.limits) }).catch(() => {}) // 一時的な通信の失敗は、次の取得で直る
    }, POLL_MS)
    return () => clearInterval(id)
  }, [api, active])

  // 設定を変えたら、概算の費用を取り直す
  const request = useMemo(() => (form && options ? buildRequest(form, options.reward_defaults) : null), [form, options])
  useEffect(() => {
    if (!api || !request) return
    let alive = true
    const t = setTimeout(() => {
      api.estimate(request).then((e) => alive && setEstimate(e)).catch(() => alive && setEstimate(null))
    }, 300)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [api, request])

  return { options, jobs, setJobs, limits, setLimits, form, setForm, estimate, request, message, setMessage, handleError }
}

/**
 * 続きにできる学習・今日の残り回数・「学習を始める」を押せるか。
 * 続きから学習できるのは、操作のしかた（実機と同じ・なめらか）が同じモデルだけ（違うと、モデルを読み込めず、失敗する。#178）
 */
function startState(jobs: Job[], form: Form, limits: Limits | null, estimate: Estimate | null, starting: boolean) {
  const completed = jobs.filter((j) => j.status === 'COMPLETED' && j.training_config.action_mode === form.actionMode)
  const remaining = limits?.remaining_today ?? 0
  const canStart = !starting && remaining > 0 && (estimate?.allowed ?? true)
  return { completed, remaining, canStart }
}

/** 設定を変える。操作のしかたを変えたとき、選んでいた続きが合わなくなったら、「最初から」に戻す */
function applyPatch(form: Form, jobs: Job[], patch: Partial<Form>): Form {
  const next = { ...form, ...patch }
  if (isLookaheadMode(next.actionMode)) next.reaction = 'none' // 先読み方式は、反応の遅れを指定できない
  if (patch.actionMode && !jobs.some((j) => j.training_id === next.parent && j.training_config.action_mode === next.actionMode)) next.parent = ''
  return next
}

/** 始められない理由（固定バーの直上に出す。#478）。始められるとき・送信中は、空 */
function startReasonText(starting: boolean, remaining: number, estimate: Estimate | null): string {
  if (starting) return ''
  if (remaining <= 0) return '今日の学習回数の残りがありません'
  if (estimate && !estimate.allowed) return estimate.reason ?? 'この設定では学習を始められません'
  return ''
}

/**
 * この画面で始めた学習（#478）。カードを強調し、開始直後にそのカードへ移り、
 * 完了したら固定バーで知らせる（強調は、そのまま残る）
 */
function useStartedJob(jobs: Job[], setMessage: (m: string) => void) {
  const [startedId, setStartedId] = useState<string | null>(null)
  const scrollToJob = useCallback((id: string) => {
    document.getElementById(`job-${id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [])
  useEffect(() => {
    if (startedId) scrollToJob(startedId)
  }, [startedId, scrollToJob])
  const prevStatus = useRef(new Map<string, Job['status']>())
  useEffect(() => {
    const prev = prevStatus.current
    const started = startedId ? jobs.find((j) => j.training_id === startedId) : undefined
    if (started?.status === 'COMPLETED' && prev.has(started.training_id) && prev.get(started.training_id) !== 'COMPLETED') {
      setMessage('学習が完了しました。結果を見てみましょう')
    }
    prevStatus.current = new Map(jobs.map((j) => [j.training_id, j.status]))
  }, [jobs, startedId, setMessage])
  return { startedId, setStartedId, scrollToJob }
}

interface StartBarProps {
  estimate: Estimate | null
  remaining: number
  canStart: boolean
  starting: boolean
  reason: string
  message: string
  startedId: string | null
  onStart: () => void
  onShowResult: (id: string) => void
  onDismissMessage: () => void
}

/** 画面下部の固定バー（#478）。設定を調整している間も、概算・今日の残り・開始ボタンが見える */
function TrainStartBar({ estimate, remaining, canStart, starting, reason, message, startedId, onStart, onShowResult, onDismissMessage }: StartBarProps) {
  return (
    <div className="bottom-bar train-start-bar" id="train-start-bar">
      {reason && <div className="login-error bottom-bar-reason" id="start-reason">{reason}</div>}
      {message && (
        <div className="info bottom-bar-message" id="train-message" role="status">
          <span>{message}</span>
          {startedId && (
            <button type="button" className="bottom-bar-link" onClick={() => onShowResult(startedId)}>結果を見る</button>
          )}
          <button type="button" className="bottom-bar-close" aria-label="通知を閉じる" onClick={onDismissMessage}>×</button>
        </div>
      )}
      <div className="bottom-bar-row">
        <div className="estimate" id="estimate">
          {estimate
            ? <>概算 {formatCost(estimate.estimated_cost)}・{formatSeconds(estimate.seconds)}<small>上限 {formatCost(estimate.budget)}</small></>
            : '概算を計算中…'}
        </div>
        <button type="button" id="start" className="start-button" disabled={!canStart} onClick={onStart}>
          {starting ? '送信中…' : `学習を始める（今日の残り ${remaining}回）`}
        </button>
      </div>
    </div>
  )
}

function TrainBody() {
  const cfg = authConfig()
  const session = useSession()
  const apiUrl = cfg?.apiUrl
  const api = useMemo(() => (apiUrl ? trainingApi(apiUrl, sessionToken) : null), [apiUrl])
  const { options, jobs, setJobs, limits, setLimits, form, setForm, estimate, request, message, setMessage, handleError } = useTrainingData(api, session)
  const catalogs = useCatalogs(jobs)
  const [starting, setStarting] = useState(false)
  const { startedId, setStartedId, scrollToJob } = useStartedJob(jobs, setMessage)
  const imported = useImportedSettings(options, setForm, jobs)

  const start = async () => {
    if (!api || !request || starting) return
    setStarting(true)
    setMessage('')
    setStartedId(null)
    try {
      const r = await api.create(request)
      setJobs((js) => [r.training, ...js])
      setLimits(r.limits)
      setStartedId(r.training.training_id)
      setMessage('学習を始めました。結果が出るまで、しばらくお待ちください（アプリを閉じても、学習は続きます）')
    } catch (e) {
      handleError(e)
    } finally {
      setStarting(false)
    }
  }

  if (!cfg) return <div className="info" id="train-unavailable">この環境では、学習を使えません（ログインの設定がありません）。</div>
  if (!options || !form) return <div className="info" id="train-loading">{message || '読み込み中…'}</div>

  const { completed, remaining, canStart } = startState(jobs, form, limits, estimate, starting)
  const set = (patch: Partial<Form>) => setForm(applyPatch(form, jobs, patch))
  const startReason = startReasonText(starting, remaining, estimate)

  return (
    <>
      <ImportedNotice imported={imported} />
      <section className="train-form" id="train-form">
        <ModePicker form={form} options={options} set={set} />
        <CourseCards form={form} set={set} />
        <label className="pick" htmlFor="parent">続きから学習する</label>
        <select id="parent" value={form.parent} onChange={(e) => set({ parent: e.target.value })}>
          <option value="">最初から</option>
          {completed.map((j) => (
            <option key={j.training_id} value={j.training_id}>{`${formatJst(j.created_at, false)} ／ ${summaryLine(j.evaluation_result)}`}</option>
          ))}
        </select>
        <WeightsPanel form={form} options={options} set={set} />
        <ReactionPanel form={form} options={options} set={set} />
        <SimilarRuns form={form} options={options} jobs={jobs} />
      </section>

      <TrainStartBar
        estimate={estimate} remaining={remaining} canStart={canStart} starting={starting}
        reason={startReason} message={message} startedId={startedId}
        onStart={start} onShowResult={scrollToJob} onDismissMessage={() => setMessage('')}
      />

      <h2>学習の結果</h2>
      <div id="jobs">
        {jobs.length === 0 && <div className="info">まだ学習していません。</div>}
        {jobs.map((j) => (
          <JobCard key={j.training_id} job={j} catalog={catalogs[jobVersion(j)] ?? null} api={api} highlighted={j.training_id === startedId} />
        ))}
      </div>
      <div className="bottom-bar-spacer" aria-hidden="true" />
    </>
  )
}

type Api = ReturnType<typeof trainingApi> | null
type Fixed = NonNullable<NonNullable<Job['evaluation_result']>['fixed']>

/** 固定コースごとの、タイムとコースアウトの回数 */
function FixedCoursesTable({ fixed, catalog }: { fixed: Fixed; catalog: Catalog }) {
  return (
    <table className="run-courses">
      <tbody>
        {catalog.bench.map((c) => {
          const measured = c.id in fixed.lap_times
          const t = fixed.lap_times[c.id] ?? null
          const n = fixed.respawns?.[c.id]
          return (
            <tr key={c.id}>
              <td>{shortCourseLabel(c.label)}</td>
              <td className={t == null ? 'fail' : ''}>{measured ? formatTime(t) : '未計測'}</td>
              <td>{n == null ? '' : `コースアウト ${n}回`}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** 「シミュレーター」ボタンと、開いたときの再生（走行データは、開いたときに読む） */
function JobSimulator({ job, catalog, api }: { job: Job; catalog: Catalog | null; api: Api }) {
  const [sim, setSim] = useState<{ laps: Laps; courseId: string } | null>(null)
  const [simError, setSimError] = useState('')
  const [loading, setLoading] = useState(false)
  const canSim = job.evaluation_result?.has_laps !== false

  const openSim = async () => {
    if (sim) { setSim(null); return }
    if (!api) return
    setLoading(true)
    setSimError('')
    try {
      const laps = await api.laps(job.training_id)
      const first = catalog?.bench.find((c) => laps.laps[c.id])?.id ?? Object.keys(laps.laps)[0]
      setSim({ laps, courseId: first })
    } catch (e) {
      setSimError(e instanceof ApiError ? e.message : '走行データを読み込めませんでした')
    } finally {
      setLoading(false)
    }
  }

  const course = sim && catalog?.bench.find((c) => c.id === sim.courseId)
  const lap = sim?.laps.laps[sim.courseId]

  return (
    <>
      {canSim && (
        <button type="button" className="sim-button" data-sim={job.training_id} disabled={loading} onClick={openSim}>
          {simLabel(sim !== null, loading)}
        </button>
      )}
      {simError && <div className="login-error">{simError}</div>}
      {sim && course && lap && catalog && (
        <div className="sim" data-sim-panel={job.training_id}>
          <div className="ctl-row chips sim-courses">
            {catalog.bench.filter((c) => sim.laps.laps[c.id]).map((c) => (
              <button key={c.id} type="button" data-course={c.id} className={c.id === sim.courseId ? 'on' : ''} onClick={() => setSim({ ...sim, courseId: c.id })}>
                {shortCourseLabel(c.label)}
              </button>
            ))}
          </div>
          <div className="sub">{lap.completed ? `${(lap.lap_time ?? 0).toFixed(2)} 秒` : '未完走（制限時間を超えた）'}</div>
          <ReplayPlayer course={course} lap={lap} dt={sim.laps.dt} body={catalog.body} />
        </div>
      )}
    </>
  )
}

function JobCard({ job, catalog, api, highlighted = false }: { job: Job; catalog: JobCatalog | null; api: Api; highlighted?: boolean }) {
  const fixed = job.evaluation_result?.fixed
  const val = job.evaluation_result?.validation

  return (
    <article
      className={`run-card${highlighted ? ' highlighted' : ''}`}
      id={`job-${job.training_id}`}
      data-job={job.training_id}
      data-status={job.status}
    >
      <h3>
        {formatJst(job.created_at, false)}
        <span className={`tag status-${job.status}`}>{STATUS_LABEL[job.status]}</span>
      </h3>
      <div className="info">{configLine(job)}</div>
      {isActive(job.status) && (
        <div className="progress-row">
          <progress max={1} value={job.progress} aria-label="学習の進み具合" />
          <span>{Math.round(job.progress * 100)}%</span>
        </div>
      )}
      {job.error && <div className="login-error">{job.error}</div>}
      {job.status === 'COMPLETED' && (
        <>
          <div className="run-total">固定コース <b>{summaryLine(job.evaluation_result)}</b></div>
          {fixed && catalog && <FixedCoursesTable fixed={fixed} catalog={catalog.table} />}
          {val && (
            <div className="run-validation">
              広い道（{val.episodes}本）: 完走 {Math.round(val.wide.completion_rate * 100)}%（平均 {formatTime(val.wide.mean_lap_time)} 秒）
            </div>
          )}
          <JobSimulator job={job} catalog={catalog?.sim ?? null} api={api} />
        </>
      )}
    </article>
  )
}
