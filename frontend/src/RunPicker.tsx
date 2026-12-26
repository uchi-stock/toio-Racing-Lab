import type { ReactNode } from 'react'
import { shortRunName, splitRuns } from './lib/data'
import { UNMEASURED } from './lib/results'
import type { Run } from './lib/types'

/** 選択欄の文字。その版で計測していない結果には、「未計測」を付ける（#339） */
const withMark = (r: Run, text: string) => (r.unmeasured ? `${text}（${UNMEASURED}）` : text)

interface Props {
  id: string
  runs: Run[]
  value: string
  onChange: (id: string) => void
  label?: (r: Run) => string
  none?: string // 「なし」の選択肢の文字（あれば、先頭に出す。値は空）
  disabled?: boolean // 走行中など、選べないとき（手動運転。#479）
}

/**
 * モデルの選択欄。メイン（一番走れているものと、基準）だけを、選択欄に出す。
 * アーカイブ（過去のモデル）は、別枠の折りたたみに分ける（#126）。選んでいるのがアーカイブなら、折りたたみを開く。
 */
export default function RunPicker({ id, runs, value, onChange, label = (r) => r.name, none, disabled }: Props) {
  const { main, archive } = splitRuns(runs)
  const inArchive = archive.some((r) => r.id === value)
  return (
    <>
      <select id={id} disabled={disabled} value={inArchive ? '__archive' : value} onChange={(e) => onChange(e.target.value)}>
        {none != null && <option value="">{none}</option>}
        {inArchive && <option value="__archive" disabled>（アーカイブのモデルを選択中）</option>}
        {main.map((r) => (
          <option key={r.id} value={r.id}>{withMark(r, label(r))}</option>
        ))}
      </select>
      {archive.length > 0 && (
        <details className="archive" open={inArchive}>
          <summary>{`アーカイブ（過去のモデル ${archive.length}件）`}</summary>
          <select id={`${id}-archive`} disabled={disabled} value={inArchive ? value : ''} onChange={(e) => onChange(e.target.value)}>
            <option value="" disabled>選んでください</option>
            {archive.map((r) => (
              <option key={r.id} value={r.id}>{withMark(r, label(r))}</option>
            ))}
          </select>
        </details>
      )}
    </>
  )
}

interface ButtonsProps {
  id: string
  runs: Run[]
  value: string
  onChange: (id: string) => void
  courseId?: string // 今のコース。ボタンの成績は、このコースのタイムを優先する（#493）
  extra?: ReactNode // メインのボタンの並びに足すもの（AI最速ボタン。#438）
}

/** モデルボタンに添える成績（#493）。未計測はバッジ、それ以外は小さな文字で出す */
export interface RunButtonMeta {
  text: string
  unmeasured: boolean
}

/**
 * ボタンの成績。今のコースのタイムがあればそれ、無ければ合計タイム。
 * その版・そのコースで計測していないものは「未計測」、計測して完走していないものは「未完走」。
 */
export function runButtonMeta(run: Run, courseId?: string): RunButtonMeta {
  if (run.unmeasured || (courseId && run.unmeasuredCourses?.includes(courseId))) {
    return { text: UNMEASURED, unmeasured: true }
  }
  const lapTimes = run.summary.lap_times
  if (courseId && lapTimes && courseId in lapTimes) {
    const t = lapTimes[courseId]
    return { text: t == null ? '未完走' : `${t.toFixed(2)}秒`, unmeasured: false }
  }
  if (run.summary.total_time != null) {
    return { text: `合計 ${run.summary.total_time.toFixed(1)}秒`, unmeasured: false }
  }
  return { text: '未完走', unmeasured: false }
}

/** モデル名＋成績（#493）。AI最速ボタン（Preview）でも同じ形で出す */
export function RunButtonLabel({ run, courseId }: { run: Run; courseId?: string }) {
  const meta = runButtonMeta(run, courseId)
  return (
    <>
      <span className="model-name">{shortRunName(run.name)}</span>
      {meta.unmeasured
        ? <span className="unmeasured-badge">{meta.text}</span>
        : <small className="run-meta">{meta.text}</small>}
    </>
  )
}

/**
 * モデルのボタン（#228）。メインのモデルを、ボタンで選ぶ。カッコ付きの補足は付けず、成績と未計測を添える（#493）。
 * アーカイブ（過去のモデル）のリンクは出さない（#462）。アドレスで指定された場合は、そのまま表示する。
 */
export function RunButtons({ id, runs, value, onChange, courseId, extra }: ButtonsProps) {
  const { main } = splitRuns(runs)
  return (
    <div className="ctl-row chips model-buttons" id={id} role="radiogroup" aria-labelledby={`${id}-label`} style={{ marginTop: 0 }}>
      {main.map((r) => (
        <button
          key={r.id} type="button" role="radio" aria-checked={r.id === value} data-run={r.id}
          className={r.id === value ? 'on' : ''} onClick={() => onChange(r.id)}
        >
          <RunButtonLabel run={r} courseId={courseId} />
        </button>
      ))}
      {extra}
    </div>
  )
}
