import { useEffect, useMemo, useState } from 'react'
import { authConfig, readSession } from './lib/auth'
import { cloudRunsFor } from './lib/cloudRuns'
import type { Version } from './lib/query'
import { trainingApi, type Job } from './lib/training'
import type { Run } from './lib/types'
import { useSession } from './LoginButton'

/**
 * 自分のクラウド学習の結果（その版のもの）。ログイン中だけ読む。ログイン前・設定が無いときは、空（固定コースの結果だけ）。
 * 読み込みに失敗したら、error を立てる（画面に一言出して、固定コースの結果は、そのまま出す）。#250
 */
export function useCloudRuns(version: Version): { runs: Run[]; error: boolean } {
  const apiUrl = authConfig()?.apiUrl
  const session = useSession()
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!apiUrl || !session) return
    let alive = true
    trainingApi(apiUrl, () => readSession()?.token ?? null)
      .list()
      .then((l) => {
        if (!alive) return
        setJobs(l.trainings)
        setFailed(false)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [apiUrl, session])

  const runs = useMemo(() => (session && jobs ? cloudRunsFor(jobs, version) : []), [session, jobs, version])
  return { runs, error: Boolean(session) && failed }
}
