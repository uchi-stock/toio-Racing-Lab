import { useRef, useState } from 'react'
import { formatJst } from './lib/format'
import {
  ACTION_LABEL, MODE_LABEL, courseLabelOfJob, isActive, summaryLine,
  type Form, type FormSection, type Job, type Options,
} from './lib/training'
import Modal from './Modal'
import { ChangedMark } from './TrainForm'

interface PickerProps {
  completed: Job[]
  form: Form
  options: Options
  bestId: string | null
  changedSections?: FormSection[]
  onSelect: (parentId: string) => void
}

const modeText = (job: Job, options: Options): string => {
  const steps = job.training_config.timesteps
  const mode = Object.entries(options.modes).find(([, n]) => n === steps)?.[0]
  const label = mode ? `${MODE_LABEL[mode] ?? mode}・` : ''
  return `${label}${steps.toLocaleString('ja-JP')}ステップ`
}

/**
 * 続きから学習する候補の選択（#484）。通常の select はスマホで文字が切れ比較できないため、
 * ボトムシート（Modal）に日時・固定コース合計・コース・学習量・操作方式・ベスト表示を並べる。
 */
export function ParentPicker({ completed, form, options, bestId, changedSections, onSelect }: PickerProps) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const selected = completed.find((j) => j.training_id === form.parent)
  const choose = (id: string) => {
    onSelect(id)
    setOpen(false)
  }
  return (
    <>
      <div className="pick" id="parent-label">続きから学習する<ChangedMark section="parent" changedSections={changedSections} /></div>
      <button
        type="button" id="parent" ref={opener} className="parent-picker" aria-label="続きから学習する"
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
      >
        <span>{selected ? `${formatJst(selected.created_at, false)} ／ ${summaryLine(selected.evaluation_result)}` : '最初から'}</span>
        <span aria-hidden="true">候補を見る</span>
      </button>
      {completed.length === 0 && <div className="hint" id="parent-none">続きから学習できる完了済みの結果は、まだありません（操作のしかたが同じものだけ選べます）。</div>}
      {open && (
        <Modal title="続きから学習する候補" onClose={() => setOpen(false)} returnFocus={opener}>
          <div className="parent-options" role="group" aria-label="続きから学習する候補">
            <button type="button" data-parent-option="" aria-pressed={form.parent === ''} className={form.parent === '' ? 'on' : ''} onClick={() => choose('')}>
              <b>最初から</b>
              <small>続きの元を使わず、新しく学習します</small>
              {form.parent === '' && <span className="parent-selected">選択中</span>}
            </button>
            {completed.map((j) => (
              <button
                key={j.training_id} type="button" data-parent-option={j.training_id}
                aria-pressed={form.parent === j.training_id} className={form.parent === j.training_id ? 'on' : ''}
                onClick={() => choose(j.training_id)}
              >
                <b>{formatJst(j.created_at, false)}</b>
                {j.training_id === bestId && <span className="best-badge">ベスト</span>}
                {form.parent === j.training_id && <span className="parent-selected">選択中</span>}
                <small>固定コース {summaryLine(j.evaluation_result)}</small>
                <small>{`コース: ${courseLabelOfJob(j)}・学習の量: ${modeText(j, options)}`}</small>
                <small>{`操作のしかた: ${ACTION_LABEL[j.training_config.action_mode] ?? j.training_config.action_mode}`}</small>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}

export type JobFilter = 'all' | 'completed' | 'active' | 'failed'
export const JOB_PAGE_SIZE = 5
export const JOB_FILTERS: { id: JobFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'completed', label: '完了' },
  { id: 'active', label: '学習中' },
  { id: 'failed', label: '失敗・中止' },
]

/** 結果一覧の絞り込み（#484）。ベストのみは、固定コース合計が最速の完了済みだけ */
export function filterJobs(jobs: Job[], filter: JobFilter, bestOnly: boolean, bestId: string | null): Job[] {
  return jobs.filter((j) => {
    if (bestOnly && j.training_id !== bestId) return false
    if (filter === 'completed') return j.status === 'COMPLETED'
    if (filter === 'active') return isActive(j.status)
    if (filter === 'failed') return j.status === 'FAILED' || j.status === 'CANCELLED' || j.status === 'BUDGET_EXCEEDED'
    return true
  })
}
