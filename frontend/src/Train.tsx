import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authConfig } from './lib/auth'
import { loadCatalog, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { formatTime, shortCourseLabel } from './lib/results'
import {
  ACTION_LABEL, ApiError, COURSE_CHOICES, MODE_LABEL, REACTION_HINT, REACTION_LABEL, REWARD_FIELDS, STATUS_LABEL, buildRequest, configLine,
  formatCost, formatSeconds, formatWeight, isActive, summaryLine, weightsSummary, trainingApi, type Estimate, type Form, type Job, type Limits, type Options,
} from './lib/training'
import type { Laps } from './lib/types'
import { RequireLogin, useSession } from './LoginButton'
import ReplayPlayer from './ReplayPlayer'
import Shell from './Shell'
import { COURSE_SHAPES } from './lib/course-shapes'

const POLL_MS = 5000

/** 学習画面。設定して学習を始め、しばらく待つと、固定コースのタイムが出る。「シミュレーター」で、走りを再生できる。 */
/** 結果カードの「シミュレーター」ボタンの文字。開いていれば閉じる、読み込み中ならその旨 */
const simLabel = (open: boolean, loading: boolean) => {
  if (open) return 'シミュレーターを閉じる'
  return loading ? '読み込み中…' : 'シミュレーター'
}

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
        <div className="pick" id="modes-label">学習の量</div>
        <div className="ctl-row chips" id="modes" role="group" aria-labelledby="modes-label" style={{ marginTop: 0 }}>
          {Object.entries(options.modes).map(([m, steps]) => (
            <button key={m} type="button" data-mode={m} className={m === form.mode ? 'on' : ''} onClick={() => set({ mode: m })}>
              {MODE_LABEL[m] ?? m}
              <small>{steps.toLocaleString('ja-JP')}</small>
            </button>
          ))}
        </div>
        <div className="pick" id="action-modes-label">操作のしかた</div>
        <div className="ctl-row chips" id="action-modes" role="group" aria-labelledby="action-modes-label" style={{ marginTop: 0 }}>
          {options.action_modes.map((a) => (
            <button key={a} type="button" data-action={a} className={a === form.actionMode ? 'on' : ''} onClick={() => set({ actionMode: a })}>
              {ACTION_LABEL[a] ?? a}
            </button>
          ))}
        </div>
        <div className="pick" id="course-label">学習に使うコース</div>
        <div className="course-cards" id="course-cards" role="radiogroup" aria-labelledby="course-label">
          {COURSE_CHOICES.map((c) => (
            <button
              key={c.id} type="button" role="radio" aria-checked={c.id === form.course} data-course-choice={c.id}
              className={c.id === form.course ? 'on' : ''} onClick={() => set({ course: c.id })}
            >
              <CourseShape id={c.id} />
              <b>{c.label}</b>
              <small>{c.hint}</small>
            </button>
          ))}
        </div>
        <label className="pick" htmlFor="parent">続きから学習する</label>
        <select id="parent" value={form.parent} onChange={(e) => set({ parent: e.target.value })}>
          <option value="">最初から</option>
          {completed.map((j) => (
            <option key={j.training_id} value={j.training_id}>{`${formatJst(j.created_at, false)} ／ ${summaryLine(j.evaluation_result)}`}</option>
          ))}
        </select>
        <details id="weights-panel">
          <summary>走りの性格を調整する<span className="state" id="weights-state">{weightsSummary(form.weights, options.reward_defaults)}</span></summary>
          <div className="weights" id="weights">
            {REWARD_FIELDS.map((f) => {
              const def = options.reward_defaults[f.key]
              const raw = form.weights[f.key]
              const value = Number.isFinite(raw) ? raw : def
              const changed = value !== def
              const pos = (v: number) => Math.min(1, Math.max(0, (v - f.min) / (f.max - f.min)))
              return (
                <div key={f.key} className="weight">
                  <div className="weight-head">
                    <span>{f.label}</span>
                    <span className={`value${changed ? ' changed' : ''}`} data-weight-value={f.key}>{formatWeight(value)}</span>
                  </div>
                  <small>{f.hint}</small>
                  <div className="slider">
                    <input
                      type="range" min={f.min} max={f.max} step={f.step} data-weight={f.key} aria-label={f.label}
                      className={changed ? 'changed' : ''} value={value}
                      onChange={(e) => set({ weights: { ...form.weights, [f.key]: Number(e.target.value) } })}
                    />
                    {Number.isFinite(def) && <i className="default-mark" aria-hidden="true" title="初期値" style={{ left: `calc(11px + (100% - 22px) * ${pos(def)})` }} />}
                  </div>
                </div>
              )
            })}
            <button type="button" id="weights-reset" onClick={() => set({ weights: { ...options.reward_defaults } })}>初期値に戻す</button>
          </div>
        </details>
        <details id="reaction-panel">
          <summary>人間らしさ（反応の遅れ）<span className="state" id="reaction-state">{REACTION_LABEL[form.reaction] ?? form.reaction}</span></summary>
          <div className="ctl-row chips" id="reactions">
            {options.reactions.map((r) => (
              <button key={r} type="button" data-reaction={r} className={r === form.reaction ? 'on' : ''} onClick={() => set({ reaction: r })}>
                {REACTION_LABEL[r] ?? r}
              </button>
            ))}
          </div>
          <div className="hint" id="reaction-hint">{REACTION_HINT[form.reaction] ?? ''}</div>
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

/** コースのカードの絵。上から見た道の形（実際のコース生成の形。scripts/gen_course_shapes.py）。 */
function CourseShape({ id }: { id: string }) {
  const pts = COURSE_SHAPES[id]
  if (!pts) return <svg viewBox="0 0 100 70" className="course-shape" aria-hidden="true" />
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ') + ' Z'
  return (
    <svg viewBox="0 0 100 70" className="course-shape" aria-hidden="true">
      <path d={d} className="road" />
      <path d={d} className="line" />
    </svg>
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
      )}
    </article>
  )
}
