import { useCallback, useEffect, useMemo, useState } from 'react'
import { authConfig, readSession } from './lib/auth'
import { loadCatalog, loadPlayableCatalog, type Catalog } from './lib/data'
import { DEFAULT_VERSION, isRealScale, parseVersion, type Version } from './lib/query'
import { UNMEASURED } from './lib/results'
import { ApiError, trainingApi } from './lib/training'
import type { Course, Lap, Laps } from './lib/types'
import { RequireLogin } from './LoginButton'
import { CourseButtons, CourseUnmeasuredNotice, ReplayStage } from './PreviewStage'
import Shell from './Shell'

/**
 * 学習結果のシミュレーター（#607）。学習画面の畳み込みではなく、ページ遷移で開く。
 * 盤面・コース選択はプレビューと共用の部品（PreviewStage）で、選択肢もプレビューと同じ5本（もてぎを含む。#614）。
 * 走行データが無いコース（過去の学習で未計測）は、選択肢から外さず未計測と出す。
 */
export default function Simulator() {
  return (
    <Shell active="train">
      <div className="title-row">
        <h2>シミュレーター</h2>
      </div>
      <RequireLogin what="学習結果のシミュレーター">
        <SimulatorBody />
      </RequireLogin>
    </Shell>
  )
}

const sessionToken = () => readSession()?.token ?? null

/** コース（プレビューと同じ選択肢）と走行データを読む。最初のコースは、指定があればそれ、無ければ計測済みの先頭 */
function useSimulatorData(jobId: string, version: Version, initialCourse: string) {
  const cfg = authConfig()
  const apiUrl = cfg?.apiUrl
  const api = useMemo(() => (apiUrl ? trainingApi(apiUrl, sessionToken) : null), [apiUrl])
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [laps, setLaps] = useState<Laps | null>(null)
  const [courseId, setCourseId] = useState(initialCourse)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!api || !jobId) return
    let alive = true
    // アーカイブの画面（2本だけ。#688）とは別に、過去の学習は、評価した版の全コースを出す
    const load = version === DEFAULT_VERSION ? loadPlayableCatalog(version) : loadCatalog(version)
    Promise.all([load, api.laps(jobId)])
      .then(([c, l]) => {
        if (!alive) return
        setCatalog(c)
        setLaps(l)
        setCourseId((cur) => (c.bench.some((b) => b.id === cur) ? cur : c.bench.find((b) => l.laps[b.id])?.id ?? c.bench[0]?.id ?? ''))
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(e instanceof ApiError ? e.message : 'データを読み込めませんでした')
      })
    return () => { alive = false }
  }, [api, jobId, version, reloadKey])

  const retry = useCallback(() => { setError(''); setReloadKey((k) => k + 1) }, [])
  const selectCourse = (id: string) => {
    setCourseId(id)
    const q = new URLSearchParams(location.search)
    q.set('course', id)
    history.replaceState(null, '', `?${q.toString()}`)
  }
  return { cfg, catalog, laps, courseId, error, retry, selectCourse }
}

/** 1行の説明（コース・タイム）。読み込み中・失敗・未計測は、その旨（プレビューと同じ形） */
function subtitle(course: Course | undefined, lap: Lap | undefined, loading: boolean, error: string): string {
  if (error) return 'データを読み込めませんでした'
  if (loading || !course) return '読み込み中…'
  if (!lap) return `自分の学習 ／ ${course.label}: ${UNMEASURED}`
  const time = lap.completed ? (lap.lap_time ?? 0).toFixed(2) + ' 秒' : '未完走（コースアウト等）'
  return `自分の学習 ／ ${course.label}: ${time}`
}

function SimulatorBody() {
  const [initial] = useState(() => new URLSearchParams(location.search))
  const jobId = initial.get('job') ?? ''
  const version = parseVersion(initial.get('v'))
  const { cfg, catalog, laps, courseId, error, retry, selectCourse } = useSimulatorData(jobId, version, initial.get('course') ?? '')

  if (!cfg) return <div className="info" id="simulator-unavailable">この環境では、学習結果のシミュレーターを使えません（ログインの設定がありません）。</div>
  if (!jobId) return <div className="info" id="simulator-no-job">学習結果が指定されていません。<a className="info-link" href="train.html">学習の結果へ戻る →</a></div>

  return <SimulatorView catalog={catalog} laps={laps} courseId={courseId} version={version} error={error} retry={retry} selectCourse={selectCourse} />
}

interface ViewProps {
  catalog: Catalog | null
  laps: Laps | null
  courseId: string
  version: Version
  error: string
  retry: () => void
  selectCourse: (id: string) => void
}

/** 盤面とコース選択。プレビューと同じ部品・同じ並び（説明・盤面・コース選択） */
function SimulatorView({ catalog, laps, courseId, version, error, retry, selectCourse }: ViewProps) {
  const course = catalog?.bench.find((c) => c.id === courseId)
  const lap = laps?.laps[courseId]
  const loading = !catalog || !laps
  const unmeasured = !error && !loading && course && !lap ? <CourseUnmeasuredNotice /> : undefined
  return (
    <>
      <div className="sub" id="sub">{subtitle(course, lap, loading, error)}</div>
      <ReplayStage
        course={course} lap={lap} dt={laps?.dt ?? 0} body={catalog?.body ?? 18} real={isRealScale(version)}
        loading={loading} error={!!error} onRetry={retry} unmeasured={unmeasured}
      />
      {error && <div className="login-error">{error}</div>}
      <CourseButtons bench={catalog?.bench ?? []} courseId={courseId} onSelect={selectCourse} />
      <a id="back-to-train" className="info-link" href="train.html">← 学習の結果へ戻る</a>
    </>
  )
}
