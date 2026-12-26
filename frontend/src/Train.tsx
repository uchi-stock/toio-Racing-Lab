import { useCallback, useEffect, useMemo, useState } from 'react'
import { authConfig, readSession } from './lib/auth'
import { jobVersion } from './lib/cloudRuns'
import { loadCatalog, loadMergedCatalog, loadPlayableCatalog, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { DEFAULT_VERSION, type Version } from './lib/query'
import { formatTime, shortCourseLabel } from './lib/results'
import {
  ACTION_LABEL, ApiError, STATUS_LABEL, bestJobId, buildRequest, configLine, defaultForm, formFromJob, formFromRun,
  isActive, isLookaheadMode, summaryLine, trainingApi,
  type Estimate, type Form, type FormSection, type Job, type Limits, type Options,
} from './lib/training'
import type { Run } from './lib/types'
import type { Laps } from './lib/types'
import { ExplanationButton } from './Explanation'
import { RequireLogin, useSession } from './LoginButton'
import ReplayPlayer from './ReplayPlayer'
import Shell from './Shell'
import { CourseCards, ModePicker, ReactionPanel, WeightsPanel } from './TrainForm'
import { TrainGuide } from './TrainGuide'
import { ImportedNotice, useImportedSettings } from './TrainImport'
import { JOB_FILTERS, JOB_PAGE_SIZE, ParentPicker, filterJobs, type JobFilter } from './TrainParent'
import { SimilarRuns } from './TrainSimilar'
import { TrainStartBar, startReasonText, useStartedJob } from './TrainStartBar'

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

const sectionsOfPatch = (patch: Partial<Form>): FormSection[] => [
  ...(patch.mode ? ['mode' as const] : []),
  ...(patch.actionMode ? ['action' as const, 'parent' as const] : []),
  ...(patch.course ? ['course' as const] : []),
  ...(patch.parent !== undefined ? ['parent' as const] : []),
  ...(patch.weights ? ['weights' as const] : []),
  ...(patch.reaction ? ['reaction' as const] : []),
]

function TrainBody() {
  const cfg = authConfig()
  const session = useSession()
  const apiUrl = cfg?.apiUrl
  const api = useMemo(() => (apiUrl ? trainingApi(apiUrl, sessionToken) : null), [apiUrl])
  const { options, jobs, setJobs, limits, setLimits, form, setForm, estimate, request, message, setMessage, handleError } = useTrainingData(api, session)
  const catalogs = useCatalogs(jobs)
  const [starting, setStarting] = useState(false)
  const { startedId, setStartedId, scrollToJob } = useStartedJob(jobs, setMessage)
  const imp = useImportedSettings(options, setForm, jobs)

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
  const bestId = bestJobId(jobs)
  const set = (patch: Partial<Form>) => {
    imp.clearSections(sectionsOfPatch(patch))
    setForm(applyPatch(form, jobs, patch))
  }
  const scrollToForm = () => document.getElementById('train-form')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  // 似た結果の「この設定を使う」: 遷移せず反映し、取り消し可能にする。スクロール位置は保つ（#485）
  const applySimilar = (run: Run) => {
    const { form: next, notes } = formFromRun(run, options)
    imp.applySettings(next, { name: run.name, notes }, form)
  }
  // 結果カードの「この設定を使う」: フォームへ反映して上部へ戻す（#484）
  const applyJobSettings = (job: Job) => {
    imp.applySettings(formFromJob(job, options), { name: `自分の学習 ${formatJst(job.created_at, false)}`, notes: [] }, form)
    scrollToForm()
  }
  // 結果カードの「続きから学習する」: 操作のしかたも元に合わせて、続きの元を選ぶ（#484）
  const continueFromJob = (job: Job) => {
    const actionMode = job.training_config.action_mode
    const next: Form = { ...form, actionMode, parent: job.training_id, reaction: isLookaheadMode(actionMode) ? 'none' : form.reaction }
    const diffs = [
      ...(actionMode !== form.actionMode ? [{ section: 'action' as const, label: `操作のしかた: ${ACTION_LABEL[actionMode] ?? actionMode}` }] : []),
      { section: 'parent' as const, label: `続きの元: ${formatJst(job.created_at, false)}` },
    ]
    imp.applySettings(next, { name: `自分の学習 ${formatJst(job.created_at, false)}`, message: '続きから学習する元を選びました。', notes: [], diffs }, form)
    scrollToForm()
  }
  const startReason = startReasonText(starting, remaining, estimate)

  return (
    <>
      <ImportedNotice imported={imp.imported} canUndo={imp.canUndo} onUndo={imp.undo} onReset={imp.resetToDefault} />
      <section className="train-form" id="train-form">
        <ModePicker form={form} options={options} set={set} changedSections={imp.changedSections} />
        <CourseCards form={form} set={set} changedSections={imp.changedSections} />
        <ParentPicker completed={completed} form={form} options={options} bestId={bestId} changedSections={imp.changedSections} onSelect={(parent) => set({ parent })} />
        <WeightsPanel form={form} options={options} set={set} changedSections={imp.changedSections} />
        <ReactionPanel form={form} options={options} set={set} changedSections={imp.changedSections} />
        <SimilarRuns form={form} options={options} jobs={jobs} onApply={applySimilar} />
      </section>

      <TrainStartBar
        estimate={estimate} remaining={remaining} canStart={canStart} starting={starting}
        reason={startReason} message={message} startedId={startedId}
        onStart={start} onShowResult={scrollToJob} onDismissMessage={() => setMessage('')}
      />

      <h2>学習の結果</h2>
      <JobList jobs={jobs} catalogs={catalogs} api={api} bestId={bestId} onContinue={continueFromJob} onUseSettings={applyJobSettings} startedId={startedId} />
      <div className="bottom-bar-spacer" aria-hidden="true" />
    </>
  )
}

/** 学習の結果一覧（#484）。初期表示は最新数件で、「もっと見る」・状態フィルタ・ベストのみ表示を持つ */
function JobList({ jobs, catalogs, api, bestId, onContinue, onUseSettings, startedId }: {
  jobs: Job[]; catalogs: Catalogs; api: Api; bestId: string | null
  onContinue: (job: Job) => void; onUseSettings: (job: Job) => void
  startedId?: string | null }) {
  const [filter, setFilter] = useState<JobFilter>('all')
  const [bestOnly, setBestOnly] = useState(false)
  const [visible, setVisible] = useState(JOB_PAGE_SIZE)
  const filtered = filterJobs(jobs, filter, bestOnly, bestId)
  const shown = filtered.slice(0, visible)
  const change = (next: () => void) => { next(); setVisible(JOB_PAGE_SIZE) }
  return (
    <div id="jobs">
      {jobs.length > 0 && (
        <div className="job-filters">
          <div className="ctl-row chips" role="group" aria-label="結果の状態で絞り込む">
            {JOB_FILTERS.map((f) => (
              <button key={f.id} type="button" data-job-filter={f.id} aria-pressed={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => change(() => setFilter(f.id))}>{f.label}</button>
            ))}
          </div>
          <button type="button" id="best-only" aria-pressed={bestOnly} className={bestOnly ? 'on' : ''} onClick={() => change(() => setBestOnly((v) => !v))}>ベストのみ表示</button>
          <div className="hint" id="jobs-count">{`${filtered.length}件中 ${shown.length}件を表示`}</div>
        </div>
      )}
      {jobs.length === 0 && <div className="info">まだ学習していません。</div>}
      {jobs.length > 0 && filtered.length === 0 && <div className="info" id="jobs-none">条件に合う結果は、ありません。</div>}
      {shown.map((j) => (
        <JobCard key={j.training_id} job={j} catalog={catalogs[jobVersion(j)] ?? null} api={api} best={j.training_id === bestId} highlighted={j.training_id === startedId} onContinue={onContinue} onUseSettings={onUseSettings} />
      ))}
      {filtered.length > visible && (
        <button type="button" id="jobs-more" onClick={() => setVisible((v) => v + JOB_PAGE_SIZE)}>{`もっと見る（残り ${filtered.length - visible}件）`}</button>
      )}
    </div>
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

function JobCard({ job, catalog, api, highlighted = false, best, onContinue, onUseSettings }: { job: Job; catalog: JobCatalog | null; api: Api; highlighted?: boolean; best?: boolean; onContinue?: (job: Job) => void; onUseSettings?: (job: Job) => void }) {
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
        {best && <span className="best-badge">ベスト</span>}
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
          <div className="job-actions">
            <button type="button" data-continue={job.training_id} onClick={() => onContinue?.(job)}>続きから学習する</button>
            <button type="button" data-use-settings={job.training_id} onClick={() => onUseSettings?.(job)}>この設定を使う</button>
          </div>
          <ExplanationButton job={job} api={api} />
          <JobSimulator job={job} catalog={catalog?.sim ?? null} api={api} />
        </>
      )}
    </article>
  )
}
