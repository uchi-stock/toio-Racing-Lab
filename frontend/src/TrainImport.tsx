import { useEffect, useState } from 'react'
import { loadCatalog } from './lib/data'
import { parseVersion } from './lib/query'
import { formFromRun, type Form, type Options } from './lib/training'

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
export function useImportedSettings(options: Options | null, setForm: (f: Form) => void): Imported | null {
  const [imported, setImported] = useState<Imported | null>(null)
  useEffect(() => {
    if (!options) return
    const params = new URLSearchParams(location.search)
    const id = params.get('from')
    if (!id) return
    let alive = true
    loadCatalog(parseVersion(params.get('v')))
      .then((catalog) => {
        if (!alive) return
        const run = catalog.runs.find((r) => r.id === id)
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

export function ImportedNotice({ imported }: { imported: Imported | null }) {
  if (!imported) return null
  if (imported.error) return <div className="info" id="imported" role="status">{imported.error}</div>
  return (
    <div className="info imported" id="imported" role="status">
      <b>「{imported.name}」の設定を入れました。</b>変えてから「学習を始める」を押してください（学習は、自動では始まりません）。
      {imported.notes.length > 0 && (
        <ul>{imported.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      )}
    </div>
  )
}
