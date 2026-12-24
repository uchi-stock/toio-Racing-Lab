import { useEffect, useMemo, useRef, useState } from 'react'
import { getJson, loadCatalog, pickDefaultRun, resolveSelection, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { ARCHIVE_LINK, ARCHIVE_VERSION, DEFAULT_VERSION, VERSION_INFO, buildQuery, collectionSwitch, isRealScale, parseVersion, type Version } from './lib/query'
import { UNMEASURED } from './lib/results'
import type { Course, Lap, Laps, Run } from './lib/types'
import ReplayPlayer from './ReplayPlayer'
import { RunButtons } from './RunPicker'
import { APP_VERSION, BUILD_TIME } from './lib/version'

const shortLabel = (c: { label: string }) => c.label.replace('易しい', '易').replace('標準', '標').replace('難しい', '難')

// 以前は、ここに置いていた。画面のテストや、ほかの画面から使えるよう、lib/data.ts へ移した
export { pickDefaultRun }

/** その版で計測していないモデルを選んだときの案内（#339）。これまでの走りは、アーカイブ（v7）で見られる */
function UnmeasuredNotice({ runId, courseId }: { runId: string; courseId: string }) {
  return (
    <div className="info" id="unmeasured" role="status">
      このモデルは、今の3コースでは、まだ計測していません（{UNMEASURED}）。
      <a className="info-link" href={`?${buildQuery(ARCHIVE_VERSION, courseId, runId)}`}>これまでの走り（{ARCHIVE_VERSION}）を見る →</a>
    </div>
  )
}

/** 1行の説明（モデル・コース・タイム）。読み込み中は、その旨 */
function subtitle(run: Run | undefined, course: Course | undefined, lap: Lap | undefined): string {
  if (!run || !course || (!lap && !run.unmeasured)) return '読み込み中…'
  const measured = lap?.completed ? `${(lap.lap_time ?? 0).toFixed(2)} 秒` : '未完走（コースアウト等）'
  return `${run.name} ／ ${course.label}: ${run.unmeasured ? UNMEASURED : measured}`
}

interface StageProps {
  run: Run | undefined
  course: Course | undefined
  lapData: { dt: number; lap: Lap } | null
  body: number
  real: boolean
}

/** 走行の再生。計測していないモデルでは、その案内 */
function Stage({ run, course, lapData, body, real }: StageProps) {
  if (run?.unmeasured) return <UnmeasuredNotice runId={run.id} courseId={course?.id ?? ''} />
  if (!course || !lapData) return <canvas id="cv" />
  return <ReplayPlayer course={course} lap={lapData.lap} dt={lapData.dt} body={body} real={real} />
}

/** ほかのコース（コース集・アーカイブ）へのリンク */
function CourseLinks({ version }: { version: Version }) {
  const other = collectionSwitch(version)
  return (
    <>
      <a id="collection-link" className="info-link" href={other.href}>{other.label}</a>
      {version === DEFAULT_VERSION && <a id="archive-link" className="info-link" href={ARCHIVE_LINK.href}>{ARCHIVE_LINK.label}</a>}
    </>
  )
}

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
    if (!data || !run || !courseId) return
    if (run.unmeasured) { // 走行のデータが無い（#339）。読みに行かず、「未計測」と出す
      history.replaceState(null, '', `?${buildQuery(version, courseId, runId)}`)
      return
    }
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
  }, [data, run, runId, courseId, version])

  if (error) return <div id="msg">データを読み込めませんでした。</div>

  return (
    <>
      <div className="sub" id="sub">{subtitle(run, course, lapData?.lap)}</div>
      <Stage run={run} course={course} lapData={lapData} body={data?.body ?? 18} real={real} />
      <div className="pick" id="courses-label">コース</div>
      <div className="ctl-row chips" id="courses" role="group" aria-labelledby="courses-label" style={{ marginTop: 0 }}>
        {data?.bench.map((c) => (
          <button key={c.id} data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => setCourseId(c.id)}>{shortLabel(c)}</button>
        ))}
      </div>
      <div className="pick" id="model-label">モデル</div>
      <RunButtons id="model" runs={data?.runs ?? []} value={runId} onChange={setRunId} />
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{VERSION_INFO[version]}</div>
      <CourseLinks version={version} />
      <a id="info-link" className="info-link" href={`info.html?${buildQuery(version, courseId, runId)}`}>コースとモデルの情報 →</a>
      <div className="info version" id="version">{`バージョン ${APP_VERSION} ／ 更新 ${BUILD_TIME ? formatJst(BUILD_TIME, false) : '-'}`}</div>
      <div id="msg" />
    </>
  )
}
