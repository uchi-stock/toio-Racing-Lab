import { formatJst } from './lib/format'
import type { Catalog } from './lib/data'
import { UNMEASURED, formatTime, lapTimeText, shortCourseLabel } from './lib/results'
import {
  HYPER_LABELS, actionLabel, baselineFor, compareWithBaseline, comparisonClass, courseConditionText, durationText, formatComparison, kindLabel, reactionLabel, resumeLabel, rewardRows, slowdown,
} from './lib/runs'
import { buildQuery, isPlayable, type Version } from './lib/query'
import type { Run, Validation } from './lib/types'

/** 走行結果の詳細カード（成績・検証・学習のパラメータ・走行の再生への入口）。走行結果の画面（Results）が使う。 */
const pct = (v?: Validation) => (v ? `${Math.round(v.completion_rate * 100)}%` : '—')

function ValidationLine({ label, v }: { label: string; v?: Validation }) {
  if (!v) return null
  return <div>{label}: 完走 {pct(v)}（平均 {formatTime(v.mean_lap_time)} 秒）</div>
}

/** 見出し。モーダルの中では、名前はモーダルのタイトルに出るので、種類と印だけを出す */
function RunHeading({ run, inModal }: { run: Run; inModal: boolean }) {
  const tags = (
    <>
      {run.kind !== 'ppo' && <span className="tag">{kindLabel(run)}</span>}
      {run.cloud && <span className="tag mine-tag">自分の学習</span>}
    </>
  )
  if (!inModal) return <h3>{run.name}{tags}</h3>
  return run.kind !== 'ppo' || run.cloud ? <div className="run-tags">{tags}</div> : null
}

/** 固定コースの合計の文字 */
function totalText(run: Run): string {
  if (run.unmeasured) return UNMEASURED
  if (run.summary.total_time == null) return '未完走あり'
  return `${run.summary.total_time.toFixed(2)} 秒${run.unmeasuredCourses?.length ? '（未計測のコースあり）' : ''}`
}

export function RunCard({ run, runs, catalog, version, inModal = false }: { run: Run; runs: Run[]; catalog: Catalog; version: Version; inModal?: boolean }) {
  const base = baselineFor(run, runs)
  const ratio = slowdown(run, base)
  const cmp = compareWithBaseline(run, base)
  const rows = rewardRows(run.reward_config)
  const changed = run.kind === 'ppo' ? rows.filter((r) => r.changed) : [] // 基準（Pure Pursuit）には、報酬が無い
  return (
    <article className="run-card" id={`run-${run.id}`} data-run={run.id}>
      <RunHeading run={run} inModal={inModal} />
      <div className="run-total">
        固定コースの合計 <b>{totalText(run)}</b>
        {ratio != null && <span className="ratio">（基準の {ratio.toFixed(1)} 倍）</span>}
        {run.kind !== 'pure_pursuit' && ( // 基準そのものには、差は出さない
          <div className={`cmp${comparisonClass(cmp)}`}>基準との差 {formatComparison(cmp)}</div>
        )}
      </div>
      <table className="run-courses">
        <tbody>
          {catalog.bench.map((c) => {
            const t = run.summary.lap_times?.[c.id] ?? null
            const n = run.summary.respawns?.[c.id]
            return (
              <tr key={c.id}>
                <td>{shortCourseLabel(c.label)}</td>
                <td className={t == null && !run.unmeasured && !run.unmeasuredCourses?.includes(c.id) ? 'fail' : ''}>
                  {/* タイムは再生へのリンク。「再生 ›」を付けて、押せることを伝える（#495） */}
                  {isPlayable(version, c.id) ? (
                    <a href={`./?${buildQuery(version, c.id, run.id)}`} aria-label={`${shortCourseLabel(c.label)}の走行を再生`}>
                      {lapTimeText(run, c.id)}
                      {t != null && <span className="replay-cue">再生 ›</span>}
                    </a>
                  ) : lapTimeText(run, c.id)}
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
      {inModal && run.kind === 'ppo' && ( // 同じ設定で、もう一度学習する（#234）。学習画面で入力済みになる。自動では始まらない
        <a className="train-link" id="train-from" href={`train.html?from=${encodeURIComponent(run.id)}&v=${version}`}>この設定で学習する</a>
      )}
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
