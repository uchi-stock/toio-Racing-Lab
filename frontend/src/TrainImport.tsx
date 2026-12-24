import { useEffect, useRef, useState } from 'react'
import InfoButton from './InfoButton'
import { isCloudId, jobToRun } from './lib/cloudRuns'
import { loadCatalog } from './lib/data'
import { parseVersion } from './lib/query'
import { formFromRun, type Form, type Job, type Options } from './lib/training'
import type { Run } from './lib/types'
import { TrainSteps } from './TrainGuide'

/** 結果の設定を入れた（または、入れられなかった）ことの案内（#234） */
export interface Imported {
  name?: string
  notes: string[]
  error?: string
}

/**
 * アドレスの ?from=<結果のid>&v=<版> の結果と同じ設定を、入力に入れる。共有しても、同じ入力済みの画面が開く。
 * ログインは画面の中で済むので、ログイン前に開いても、アドレスは残り、ログイン後に同じ入力済みの画面になる。
 * 学習は、自動では始まらない（費用が出るため。#25）。
 */
export function useImportedSettings(options: Options | null, setForm: (f: Form) => void, jobs: Job[]): Imported | null {
  const [imported, setImported] = useState<Imported | null>(null)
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
        setImported({ name: run.name, notes })
      })
      .catch(() => alive && setImported({ notes: [], error: '元の結果を読み込めなかったため、設定を入れられませんでした。既定の設定です。' }))
    return () => {
      alive = false
    }
  }, [options, setForm])
  return imported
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

/**
 * 引き継ぎの案内。画面の上は、短い1行とℹ️だけ。細かい注意は、ℹ️のモーダルに入れる（#337）。
 * 行は、自動では消さない。読み込めなかったときの理由は、大事なので、モーダルに隠さず、そのまま出す。
 */
export function ImportedNotice({ imported }: { imported: Imported | null }) {
  if (!imported) return null
  if (imported.error) return <div className="info" id="imported" role="status">{imported.error}</div>
  return (
    <div className="info imported" id="imported">
      <b role="status">「{imported.name}」の設定を入れました。</b>
      <InfoButton label="引き継いだ設定">
        <div className="help-body">
          <p>「{imported.name}」の設定を入れました。変えてから「学習を始める」を押してください（学習は、自動では始まりません）。</p>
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
  )
}
