import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authConfig } from './lib/auth'
import { loadCatalog, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { formatTime, shortCourseLabel } from './lib/results'
import {
  ACTION_LABEL, ApiError, COURSE_CHOICES, MODE_LABEL, REACTION_LABEL, REWARD_FIELDS, STATUS_LABEL, buildRequest, configLine,
  formatCost, formatSeconds, isActive, summaryLine, trainingApi, type Estimate, type Form, type Job, type Limits, type Options,
} from './lib/training'
import type { Laps } from './lib/types'
import { RequireLogin, useSession } from './LoginButton'
import ReplayPlayer from './ReplayPlayer'
import Shell from './Shell'

const POLL_MS = 5000

/** 学習画面。設定して学習を始め、しばらく待つと、固定コースのタイムが出る。「シミュレーター」で、走りを再生できる。 */
export default function Train() {
  return (
    <Shell active="train">
      <h2>学習</h2>
      <RequireLogin what="学習">
        <TrainBody />
      </RequireLogin>
    </Shell>
  )
}

function TrainBody() {
  const cfg = authConfig()
  const session = useSession()
  const token = useRef<string | null>(null)
  token.current = session?.token ?? null
  const api = useMemo(() => (cfg ? trainingApi(cfg.apiUrl, () => token.current) : null), [cfg?.apiUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  const [options, setOptions] = useState<Options | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [limits, setLimits] = useState<Limits | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [message, setMessage] = useState('')
  const [starting, setStarting] = useState(false)

  const handleError = useCallback((e: unknown) => setMessage(e instanceof ApiError ? e.message : '学習の操作に失敗しました'), [])

  // 画面の初期値（設定・今日の残り）と、自分の学習の一覧と、固定コースの形
  useEffect(() => {
    if (!api || !session) return
    let alive = true
    Promise.all([api.options(), api.list()])
      .then(([o, l]) => {
        if (!alive) return
        setOptions(o)
        setLimits(o.limits)
        setJobs(l.trainings)
        setForm((f) => f ?? { mode: 'quick', actionMode: 'discrete', reaction: 'none', weights: { ...o.reward_defaults }, course: 'a4-tight', parent: '' })
      })
      .catch((e) => alive && handleError(e))
    loadCatalog('v5').then((c) => alive && setCatalog(c)).catch(console.error)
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

  const start = async () => {
    if (!api || !request || starting) return
    setStarting(true)
    setMessage('')
    try {
      const r = await api.create(request)
      setJobs((js) => [r.training, ...js])
      setLimits(r.limits)
      setMessage('学習を始めました。結果が出るまで、しばらくお待ちください（アプリを閉じても、学習は続きます）')
    } catch (e) {
      handleError(e)
    } finally {
      setStarting(false)
    }
  }

  if (!cfg) return <div className="info" id="train-unavailable">この環境では、学習を使えません（ログインの設定がありません）。</div>
  if (!options || !form) return <div className="info" id="train-loading">{message || '読み込み中…'}</div>

  // 続きから学習できるのは、操作のしかた（実機と同じ・なめらか）が同じモデルだけ（違うと、モデルを読み込めず、失敗する。#178）
  const completed = jobs.filter((j) => j.status === 'COMPLETED' && j.training_config.action_mode === form.actionMode)
  const remaining = limits?.remaining_today ?? 0
  const canStart = !starting && remaining > 0 && (estimate?.allowed ?? true)
  const set = (patch: Partial<Form>) => {
    const next = { ...form, ...patch }
    // 操作のしかたを変えたとき、選んでいた続きが合わなくなったら、「最初から」に戻す
    if (patch.actionMode && !jobs.some((j) => j.training_id === next.parent && j.training_config.action_mode === next.actionMode)) next.parent = ''
    setForm(next)
  }

  return (
    <>
      <div className="info">設定を決めて「学習を始める」を押します。結果が出るまで、数分かかります。</div>
      <section className="train-form" id="train-form">
        <label className="pick">学習の量</label>
        <div className="ctl-row chips" id="modes" style={{ marginTop: 0 }}>
          {Object.entries(options.modes).map(([m, steps]) => (
            <button key={m} type="button" data-mode={m} className={m === form.mode ? 'on' : ''} onClick={() => set({ mode: m })}>
              {MODE_LABEL[m] ?? m}
              <small>{steps.toLocaleString('ja-JP')}</small>
            </button>
          ))}
        </div>
        <label className="pick">操作のしかた</label>
        <div className="ctl-row chips" id="action-modes" style={{ marginTop: 0 }}>
          {options.action_modes.map((a) => (
            <button key={a} type="button" data-action={a} className={a === form.actionMode ? 'on' : ''} onClick={() => set({ actionMode: a })}>
              {ACTION_LABEL[a] ?? a}
            </button>
          ))}
        </div>
        <label className="pick" htmlFor="course">学習に使うコース</label>
        <select id="course" value={form.course} onChange={(e) => set({ course: e.target.value })}>
          {COURSE_CHOICES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <label className="pick" htmlFor="parent">続きから学習する</label>
        <select id="parent" value={form.parent} onChange={(e) => set({ parent: e.target.value })}>
          <option value="">最初から</option>
          {completed.map((j) => (
            <option key={j.training_id} value={j.training_id}>{`${formatJst(j.created_at, false)} ／ ${summaryLine(j.evaluation_result)}`}</option>
          ))}
        </select>
        <details>
          <summary>報酬の重み（走りの性格）</summary>
          <div className="weights" id="weights">
            {REWARD_FIELDS.map((f) => (
              <label key={f.key} className="weight">
                <span>{f.label}<small>{f.hint}</small></span>
                <input
                  type="number" step="0.05" inputMode="decimal" data-weight={f.key}
                  className={form.weights[f.key] !== options.reward_defaults[f.key] ? 'changed' : ''}
                  value={form.weights[f.key] ?? ''}
                  onChange={(e) => set({ weights: { ...form.weights, [f.key]: e.target.value === '' ? NaN : Number(e.target.value) } })}
                />
              </label>
            ))}
            <button type="button" id="weights-reset" onClick={() => set({ weights: { ...options.reward_defaults } })}>初期値に戻す</button>
          </div>
        </details>
        <details>
          <summary>人の反応の遅れ</summary>
          <div className="ctl-row chips" id="reactions">
            {options.reactions.map((r) => (
              <button key={r} type="button" data-reaction={r} className={r === form.reaction ? 'on' : ''} onClick={() => set({ reaction: r })}>
                {REACTION_LABEL[r] ?? r}
              </button>
            ))}
          </div>
        </details>
        <div className="estimate" id="estimate">
          {estimate
            ? `概算 ${formatCost(estimate.estimated_cost)}・${formatSeconds(estimate.seconds)}（上限 ${formatCost(estimate.budget)}）`
            : '概算を計算中…'}
          {estimate && !estimate.allowed && <div className="login-error">{estimate.reason}</div>}
        </div>
        <button type="button" id="start" className="start-button" disabled={!canStart} onClick={start}>
          {starting ? '送信中…' : `学習を始める（今日の残り ${remaining}回）`}
        </button>
        {message && <div className="info" id="train-message" role="status">{message}</div>}
      </section>

      <h2>学習の結果</h2>
      <div id="jobs">
        {jobs.length === 0 && <div className="info">まだ学習していません。</div>}
        {jobs.map((j) => <JobCard key={j.training_id} job={j} catalog={catalog} api={api} />)}
      </div>
    </>
  )
}

function JobCard({ job, catalog, api }: { job: Job; catalog: Catalog | null; api: ReturnType<typeof trainingApi> | null }) {
  const [sim, setSim] = useState<{ laps: Laps; courseId: string } | null>(null)
  const [simError, setSimError] = useState('')
  const [loading, setLoading] = useState(false)
  const fixed = job.evaluation_result?.fixed
  const val = job.evaluation_result?.validation
  const canSim = job.status === 'COMPLETED' && job.evaluation_result?.has_laps !== false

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
    <article className="run-card" data-job={job.training_id} data-status={job.status}>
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
          {fixed && catalog && (
            <table className="run-courses">
              <tbody>
                {catalog.bench.map((c) => {
                  const t = fixed.lap_times[c.id] ?? null
                  const n = fixed.respawns?.[c.id]
                  return (
                    <tr key={c.id}>
                      <td>{shortCourseLabel(c.label)}</td>
                      <td className={t == null ? 'fail' : ''}>{formatTime(t)}</td>
                      <td>{n == null ? '' : `コースアウト ${n}回`}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          {val && (
            <div className="run-validation">
              広い道（{val.episodes}本）: 完走 {Math.round(val.wide.completion_rate * 100)}%（平均 {formatTime(val.wide.mean_lap_time)} 秒）
            </div>
          )}
          {canSim && (
            <button type="button" className="sim-button" data-sim={job.training_id} disabled={loading} onClick={openSim}>
              {sim ? 'シミュレーターを閉じる' : loading ? '読み込み中…' : 'シミュレーター'}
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
      )}
    </article>
  )
}
