import { useCallback, useEffect, useRef, useState } from 'react'
import InfoButton from './InfoButton'
import { isCloudId, jobToRun } from './lib/cloudRuns'
import { loadCatalog } from './lib/data'
import { parseVersion } from './lib/query'
import { defaultForm, diffFromDefault, formFromRun, type Form, type FormDiff, type FormSection, type Job, type Options } from './lib/training'
import type { Run } from './lib/types'
import { TrainSteps } from './TrainGuide'

/** 結果の設定を入れた（または、入れられなかった）ことの案内（#234・#485） */
export interface Imported {
  name?: string
  /** 見出しの上書き（「続きから学習する元を選びました」など）。無ければ「「名前」の設定を入れました。」 */
  message?: string
  notes: string[]
  /** 既定の設定との差分。モーダルを開かなくても分かるよう、画面上にチップで出す（#485） */
  diffs?: FormDiff[]
  error?: string
}

export interface ImportedSettings {
  imported: Imported | null
  /** ページ遷移せずフォームへ反映し、取り消し可能な通知を出す（#485）。previous は取り消しで戻す先 */
  applySettings: (next: Form, notice: Omit<Imported, 'diffs' | 'error'> & { diffs?: FormDiff[] }, previous: Form) => void
  undo: () => void
  resetToDefault: () => void
  /** 利用者が自分で変えたセクションの「引き継ぎで変更」の印とチップを消す */
  clearSections: (sections: FormSection[]) => void
  /** 印を出すセクション */
  changedSections: FormSection[]
  canUndo: boolean
}

/**
 * アドレスの ?from=<結果のid>&v=<版> の結果と同じ設定を、入力に入れる。共有しても、同じ入力済みの画面が開く。
 * ログインは画面の中で済むので、ログイン前に開いても、アドレスは残り、ログイン後に同じ入力済みの画面になる。
 * 学習は、自動では始まらない（費用が出るため。#25）。
 * 画面内からの反映（似た結果・結果カード。#484・#485）も、同じ通知と取り消しを使う。
 */
export function useImportedSettings(options: Options | null, setForm: (f: Form) => void, jobs: Job[]): ImportedSettings {
  const [imported, setImported] = useState<Imported | null>(null)
  const [previous, setPrevious] = useState<Form | null>(null)
  const jobsRef = useRef(jobs) // 一覧の取り直しで、入れ直さないよう、最新の一覧は、ref で読む
  useEffect(() => {
    jobsRef.current = jobs
  })
  useEffect(() => {
    if (!options) return
    const params = new URLSearchParams(location.search)
    const id = params.get('from')
    if (!id) return
    let alive = true
    findRun(id, params.get('v'), jobsRef.current)
      .then((run) => {
        if (!alive) return
        if (!run || run.kind !== 'ppo') {
          setImported({ notes: [], error: '元の結果が見つからないため、設定を入れられませんでした。既定の設定です。' })
          return
        }
        const { form, notes } = formFromRun(run, options)
        setForm(form)
        setPrevious(null) // 共有リンクから開いた場合は、戻す先は「既定の設定に戻す」だけ
        setImported({ name: run.name, notes, diffs: diffFromDefault(form, options) })
      })
      .catch(() => alive && setImported({ notes: [], error: '元の結果を読み込めなかったため、設定を入れられませんでした。既定の設定です。' }))
    return () => {
      alive = false
    }
  }, [options, setForm])

  const applySettings = useCallback<ImportedSettings['applySettings']>((next, notice, prev) => {
    if (!options) return
    setForm(next)
    setPrevious(prev)
    setImported({ ...notice, diffs: notice.diffs ?? diffFromDefault(next, options) })
  }, [options, setForm])

  const undo = useCallback(() => {
    if (previous) setForm(previous)
    setPrevious(null)
    setImported(null)
  }, [previous, setForm])

  const resetToDefault = useCallback(() => {
    if (options) setForm(defaultForm(options))
    setPrevious(null)
    setImported(null)
  }, [options, setForm])

  const clearSections = useCallback((sections: FormSection[]) => {
    if (sections.length === 0) return
    setImported((cur) => (cur?.diffs ? { ...cur, diffs: cur.diffs.filter((d) => !sections.includes(d.section)) } : cur))
  }, [])

  return {
    imported: imported ? { ...imported } : null,
    applySettings,
    undo,
    resetToDefault,
    clearSections,
    changedSections: imported?.diffs?.map((d) => d.section) ?? [],
    canUndo: previous !== null,
  }
}

/**
 * 設定の元の結果を探す。自分のクラウド学習（id が cloud- で始まる）は、学習の一覧から。
 * それ以外は、固定コースの結果の一覧（版ごとのJSON）から（#234・#250）。
 */
async function findRun(id: string, version: string | null, jobs: Job[]): Promise<Run | undefined> {
  if (isCloudId(id)) return jobs.map((j) => jobToRun(j, null)).find((r) => r?.id === id) ?? undefined
  const catalog = await loadCatalog(parseVersion(version))
  return catalog.runs.find((r) => r.id === id)
}

interface NoticeProps {
  imported: Imported | null
  canUndo?: boolean
  onUndo?: () => void
  onReset?: () => void
}

/**
 * 引き継ぎの案内（#485）。差分（既定との違いと、元の結果と違うところ）はモーダルに隠さず画面上に出し、
 * 「取り消す」「既定の設定に戻す」を付ける。細かい注意と手順は、ℹ️のモーダルにも残す（#337）。
 * 行は、自動では消さない。読み込めなかったときの理由は、大事なので、そのまま出す。
 */
export function ImportedNotice({ imported, canUndo, onUndo, onReset }: NoticeProps) {
  if (!imported) return null
  if (imported.error) return <div className="info" id="imported" role="status">{imported.error}</div>
  const heading = imported.message ?? `「${imported.name}」の設定を入れました。`
  const diffs = imported.diffs ?? []
  const showActions = Boolean((canUndo && onUndo) || onReset)
  return (
    <div className="info imported" id="imported">
      <div className="imported-head">
        <b role="status">{heading}</b>
        <InfoButton label="引き継いだ設定">
          <div className="help-body">
            <p>「{imported.name ?? '元の結果'}」の設定を入れました。変えてから「学習を始める」を押してください（学習は、自動では始まりません）。</p>
            {imported.notes.length > 0 && (
              <>
                <h3>元の結果と違うところ</h3>
                <ul>{imported.notes.map((n) => <li key={n}>{n}</li>)}</ul>
              </>
            )}
            <TrainSteps />
          </div>
        </InfoButton>
      </div>
      <NoticeDiffs imported={imported} diffs={diffs} />
      {showActions && (
        <div className="imported-actions">
          {canUndo && onUndo && <button type="button" id="imported-undo" onClick={onUndo}>取り消す</button>}
          {onReset && <button type="button" id="imported-reset" onClick={onReset}>既定の設定に戻す</button>}
        </div>
      )}
    </div>
  )
}

/** 差分チップと、元の結果と違うところの一覧（モーダルに隠さない。#485） */
function NoticeDiffs({ imported, diffs }: { imported: Imported; diffs: FormDiff[] }) {
  return (
    <>
      {diffs.length > 0 && (
        <ul className="imported-diffs" id="imported-diffs" aria-label="既定の設定との差分">
          {diffs.map((d) => <li key={d.section} data-diff={d.section}>{d.label}</li>)}
        </ul>
      )}
      {diffs.length === 0 && imported.diffs && <div className="hint" id="imported-no-diff">既定の設定と同じです。</div>}
      {imported.notes.length > 0 && (
        <ul className="imported-notes" id="imported-notes" aria-label="元の結果と違うところ">
          {imported.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
    </>
  )
}
