import { useEffect, useMemo, useState } from 'react'
import { loadCatalog, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { formatTime, shortCourseLabel } from './lib/results'
import {
  HYPER_LABELS, SORT_LABELS, actionLabel, baselineFor, courseConditionText, durationText, kindLabel, reactionLabel,
  resumeLabel, rewardRows, slowdown, sortRuns, type SortKey,
} from './lib/runs'
import { buildQuery } from './lib/query'
import type { Run, Validation } from './lib/types'
import Shell from './Shell'

const pct = (v?: Validation) => (v ? `${Math.round(v.completion_rate * 100)}%` : '—')

function ValidationLine({ label, v }: { label: string; v?: Validation }) {
  if (!v) return null
  return <div>{label}: 完走 {pct(v)}（平均 {formatTime(v.mean_lap_time)} 秒）</div>
}

function RunCard({ run, runs, catalog }: { run: Run; runs: Run[]; catalog: Catalog }) {
  const base = baselineFor(run, runs)
  const ratio = slowdown(run, base)
  const rows = rewardRows(run.reward_config)
  const changed = run.kind === 'ppo' ? rows.filter((r) => r.changed) : [] // 基準（Pure Pursuit）には、報酬が無い
  return (
    <article className="run-card" data-run={run.id}>
      <h3>
        {run.name}
        {run.kind !== 'ppo' && <span className="tag">{kindLabel(run)}</span>}
        {run.archived && <span className="archived-tag">アーカイブ</span>}
      </h3>
      <div className="run-total">
        固定コースの合計 <b>{run.summary.total_time == null ? '未完走あり' : `${run.summary.total_time.toFixed(2)} 秒`}</b>
        {ratio != null && <span className="ratio">（基準の {ratio.toFixed(1)} 倍）</span>}
      </div>
      <table className="run-courses">
        <tbody>
          {catalog.bench.map((c) => {
            const t = run.summary.lap_times?.[c.id] ?? null
            const n = run.summary.respawns?.[c.id]
            return (
              <tr key={c.id}>
                <td>{shortCourseLabel(c.label)}</td>
                <td className={t == null ? 'fail' : ''}>
                  <a href={`./?${buildQuery('v5', c.id, run.id)}`}>{formatTime(t)}</a>
                </td>
                <td>{n == null ? '' : `コースアウト ${n}回`}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {run.validation && (
        <div className="run-validation">
          <ValidationLine label="広い道（20本）" v={run.validation.wide} />
          <ValidationLine label="学習と同じ条件（20本）" v={run.validation.same} />
        </div>
      )}
      <details>
        <summary>学習のパラメータ{changed.length > 0 && `（初期値と違う報酬: ${changed.length}）`}</summary>
        <dl className="run-params">
          <dt>学習の回数</dt><dd>{run.timesteps != null ? `${run.timesteps.toLocaleString()} ステップ` : '（記録なし）'}</dd>
          <dt>学習にかかった時間</dt><dd>{durationText(run.train_seconds)}</dd>
          <dt>操作の方式</dt><dd>{actionLabel(run)}（人間並みの反応: {reactionLabel(run)}）</dd>
          <dt>続きの元</dt><dd>{resumeLabel(run, runs)}</dd>
          <dt>学習したコース</dt><dd>{courseConditionText(run.course_conditions)}</dd>
          <dt>登録日時</dt><dd>{formatJst(run.created)}</dd>
          {run.kind === 'ppo' && rows.map((r) => (
            <FragmentRow key={r.key} label={`報酬: ${r.label}`} value={r.value} initial={r.initial} changed={r.changed} />
          ))}
          {run.hyperparameters && Object.entries(run.hyperparameters).map(([k, v]) => (
            <FragmentRow key={k} label={HYPER_LABELS[k] ?? k} value={v} />
          ))}
        </dl>
        {run.note && <p className="run-note">{run.note}</p>}
      </details>
    </article>
  )
}

function FragmentRow({ label, value, initial, changed }: { label: string; value: number; initial?: number; changed?: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={changed ? 'changed' : ''}>{value}{changed && initial != null && `（初期値 ${initial}）`}</dd>
    </>
  )
}

/** 学習結果の一覧。成績（固定コースのタイム・検証）と、学習のパラメータを、モデルごとのカードで見比べる。 */
export default function Runs() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [sort, setSort] = useState<SortKey>('total')

  useEffect(() => {
    let alive = true
    loadCatalog('v5')
      .then((c) => alive && setCatalog(c))
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const sorted = useMemo(() => (catalog ? sortRuns(catalog.runs, sort) : []), [catalog, sort])

  return (
    <Shell active="runs">
      <h2>学習結果（固定コースv5）</h2>
      <div className="info">
        モデルごとの成績と、学習のパラメータです。タイムを押すと、そのコースとモデルのプレビューを開きます。
      </div>
      <div className="ctl-row" id="sort">
        {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
          <button key={k} type="button" data-sort={k} className={k === sort ? 'on' : ''} onClick={() => setSort(k)}>
            {SORT_LABELS[k]}
          </button>
        ))}
      </div>
      {error && <div className="info">結果を読み込めませんでした。</div>}
      {!catalog && !error && <div className="info">読み込み中…</div>}
      <div id="runs">{catalog && sorted.map((r) => <RunCard key={r.id} run={r} runs={catalog.runs} catalog={catalog} />)}</div>
    </Shell>
  )
}
