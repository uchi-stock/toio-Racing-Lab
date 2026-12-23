import { useEffect, useMemo, useRef, useState } from 'react'
import { getJson, loadCatalog, pickDefaultRun, resolveSelection, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { VERSION_INFO, buildQuery, collectionSwitch, isRealScale, parseVersion } from './lib/query'
import type { Lap, Laps } from './lib/types'
import ReplayPlayer from './ReplayPlayer'
import { RunButtons } from './RunPicker'
import { APP_VERSION, BUILD_TIME } from './lib/version'

const shortLabel = (c: { label: string }) => c.label.replace('易しい', '易').replace('標準', '標').replace('難しい', '難')

// 以前は、ここに置いていた。画面のテストや、ほかの画面から使えるよう、lib/data.ts へ移した
export { pickDefaultRun }

export default function Preview() {
  const [initial] = useState(() => new URLSearchParams(location.search))
  const version = parseVersion(initial.get('v'))
  const real = isRealScale(version)

  const [data, setData] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [runId, setRunId] = useState('')
  const [courseId, setCourseId] = useState('')
  const [lapData, setLapData] = useState<{ dt: number; lap: Lap } | null>(null)
  const lapsCache = useRef<Record<string, Laps>>({})

  // 結果の一覧とコースを読む
  useEffect(() => {
    let alive = true
    loadCatalog(version)
      .then((c) => {
        if (!alive) return
        const sel = resolveSelection(initial, c)
        setData(c)
        setRunId(sel.runId)
        setCourseId(sel.courseId)
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [version, initial])

  const course = useMemo(() => data?.bench.find((c) => c.id === courseId), [data, courseId])
  const run = useMemo(() => data?.runs.find((r) => r.id === runId), [data, runId])

  // 選んだ結果の走行を読み込み、頭から再生する。選択は、アドレスにも反映する
  useEffect(() => {
    if (!data || !runId || !courseId) return
    let alive = true
    const key = `${runId}:${version}`
    const load = lapsCache.current[key]
      ? Promise.resolve(lapsCache.current[key])
      : getJson<Laps>(`results/${runId}/laps_${version}.json`).then((l) => (lapsCache.current[key] = l))
    load
      .then((l) => {
        if (!alive) return
        setLapData({ dt: l.dt, lap: l.laps[courseId] })
        history.replaceState(null, '', `?${buildQuery(version, courseId, runId)}`)
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [data, runId, courseId, version])

  if (error) return <div id="msg">データを読み込めませんでした。</div>

  const lapText = lapData?.lap.completed ? `${(lapData.lap.lap_time ?? 0).toFixed(2)} 秒` : '未完走（コースアウト等）'
  return (
    <>
      <div className="sub" id="sub">
        {run && course && lapData
          ? `${run.name} ／ ${course.label}: ${lapText}`
          : '読み込み中…'}
      </div>
      {course && lapData && data ? <ReplayPlayer course={course} lap={lapData.lap} dt={lapData.dt} body={data.body} real={real} /> : <canvas id="cv" />}
      <div className="pick" id="courses-label">コース</div>
      <div className="ctl-row chips" id="courses" role="group" aria-labelledby="courses-label" style={{ marginTop: 0 }}>
        {data?.bench.map((c) => (
          <button key={c.id} data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => setCourseId(c.id)}>{shortLabel(c)}</button>
        ))}
      </div>
      <div className="pick" id="model-label">モデル</div>
      <RunButtons id="model" runs={data?.runs ?? []} value={runId} onChange={setRunId} />
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{VERSION_INFO[version]}</div>
      <a id="collection-link" className="info-link" href={collectionSwitch(version).href}>{collectionSwitch(version).label}</a>
      <a id="info-link" className="info-link" href={`info.html?${buildQuery(version, courseId, runId)}`}>コースとモデルの情報 →</a>
      <div className="info version" id="version">{`バージョン ${APP_VERSION} ／ 更新 ${BUILD_TIME ? formatJst(BUILD_TIME, false) : '-'}`}</div>
      <div id="msg" />
    </>
  )
}
