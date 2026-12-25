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
}

/**
 * モデルの選択欄。メイン（一番走れているものと、基準）だけを、選択欄に出す。
 * アーカイブ（過去のモデル）は、別枠の折りたたみに分ける（#126）。選んでいるのがアーカイブなら、折りたたみを開く。
 */
export default function RunPicker({ id, runs, value, onChange, label = (r) => r.name, none }: Props) {
  const { main, archive } = splitRuns(runs)
  const inArchive = archive.some((r) => r.id === value)
  return (
    <>
      <select id={id} value={inArchive ? '__archive' : value} onChange={(e) => onChange(e.target.value)}>
        {none != null && <option value="">{none}</option>}
        {inArchive && <option value="__archive" disabled>（アーカイブのモデルを選択中）</option>}
        {main.map((r) => (
          <option key={r.id} value={r.id}>{withMark(r, label(r))}</option>
        ))}
      </select>
      {archive.length > 0 && (
        <details className="archive" open={inArchive}>
          <summary>{`アーカイブ（過去のモデル ${archive.length}件）`}</summary>
          <select id={`${id}-archive`} value={inArchive ? value : ''} onChange={(e) => onChange(e.target.value)}>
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
  extra?: ReactNode // メインのボタンの並びに足すもの（AI最速ボタン。#438）
}

/**
 * モデルのボタン（#228）。メインのモデルを、ボタンで選ぶ。名前だけで、カッコ付きの補足は付けない。
 * アーカイブ（過去のモデル）は、今までどおり、別枠の折りたたみの選択欄に分ける。選んでいるのがアーカイブなら、開いておく。
 */
export function RunButtons({ id, runs, value, onChange, extra }: ButtonsProps) {
  const { main, archive } = splitRuns(runs)
  const inArchive = archive.some((r) => r.id === value)
  return (
    <>
      <div className="ctl-row chips model-buttons" id={id} role="radiogroup" aria-labelledby={`${id}-label`} style={{ marginTop: 0 }}>
        {main.map((r) => (
          <button
            key={r.id} type="button" role="radio" aria-checked={r.id === value} data-run={r.id}
            className={r.id === value ? 'on' : ''} onClick={() => onChange(r.id)}
          >
            {shortRunName(r.name)}
          </button>
        ))}
        {extra}
      </div>
      {archive.length > 0 && (
        <details className="archive" open={inArchive}>
          <summary>{`アーカイブ（過去のモデル ${archive.length}件）`}</summary>
          <select id={`${id}-archive`} aria-label="アーカイブのモデル" value={inArchive ? value : ''} onChange={(e) => onChange(e.target.value)}>
            <option value="" disabled>選んでください</option>
            {archive.map((r) => (
              <option key={r.id} value={r.id}>{withMark(r, r.name)}</option>
            ))}
          </select>
        </details>
      )}
    </>
  )
}
