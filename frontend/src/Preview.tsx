import { useEffect, useMemo, useRef, useState } from 'react'
import { getJson, loadCatalog, loadPlayableCatalog, pickDefaultRun, pickFastestAiRun, resolveSelection, shortRunName, splitRuns, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { ARCHIVE_VERSION, buildQuery, COLLECTION_VERSION, collectionSwitch, courseInfo, DEFAULT_VERSION, isRealScale, parseVersion, sourceVersion, type Version } from './lib/query'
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

/** 読み込んだ走行。どのモデル・コースのものかも持つ（次の走行を読み込む間、別のコースの走りと取り違えない） */
interface LapData {
  runId: string
  course: Course
  dt: number
  lap: Lap
}

interface StageProps {
  run: Run | undefined
  course: Course | undefined
  lapData: LapData | null
  body: number
  real: boolean
}

/** 走行の再生。計測していないモデルでは、その案内 */
function Stage({ run, course, lapData, body, real }: StageProps) {
  if (run?.unmeasured) return <UnmeasuredNotice runId={run.id} courseId={course?.id ?? ''} />
  if (!lapData) return <canvas id="cv" />
  return <ReplayPlayer course={lapData.course} lap={lapData.lap} dt={lapData.dt} body={body} real={real} />
}

/** アーカイブ（コース集の画面）と、固定コースの、行き来のリンク。コース選択のすぐ下に出す（#333） */
function CollectionLink({ version }: { version: Version }) {
  const other = collectionSwitch(version)
  return <a id="collection-link" className="info-link" href={other.href}>{other.label}</a>
}

/**
 * AI最速モデルのボタン（#438）。v8ではAIがすべてアーカイブ扱いで、モデルボタンに出ない。
 * コース集（k1）で計測した最速AIを、計測済みのコースのプレビューへリンクする。
 * 今のコースで計測済みならそのコース、次に今の版にもあるコース、最後に最初の計測済みコースを開く。
 */
function FastestAiButton({ run, courseId, bench }: { run: Run; courseId: string; bench: Course[] }) {
  const measured = Object.entries(run.summary.lap_times ?? {}).filter(([, t]) => t != null).map(([id]) => id)
  const course = measured.includes(courseId) ? courseId : measured.find((id) => bench.some((c) => c.id === id)) ?? measured[0] ?? courseId
  return (
    <a id="fastest-ai" className="chip-link" data-run={run.id} href={`?${buildQuery(COLLECTION_VERSION, course, run.id)}`}>
      {`AI最速（${shortRunName(run.name)}）`}
    </a>
  )
}

/** モデル選択。最速AIがメインのボタンに無いときは、AI最速ボタンを足す（#438） */
function ModelButtons({ data, runId, setRunId, fastestAi, courseId }: {
  data: Catalog | null; runId: string; setRunId: (id: string) => void; fastestAi: Run | null; courseId: string
}) {
  const extra = fastestAi && data && !splitRuns(data.runs).main.some((r) => r.id === fastestAi.id)
    ? <FastestAiButton run={fastestAi} courseId={courseId} bench={data.bench} />
    : undefined
  return (
    <>
      <div className="pick" id="model-label">モデル</div>
      <RunButtons id="model" runs={data?.runs ?? []} value={runId} onChange={setRunId} extra={extra} />
      {/* 走行履歴はトップのタブから外し、アーカイブ（過去のモデル）の記載があった場所に置く（#462） */}
      <a id="results-link" className="info-link" href="results.html">走行履歴 →</a>
    </>
  )
}

/** AI最速ボタン用に、コース集（k1）の計測から最速AIを読む（v8だけ。読めなくても、プレビュー自体は出す。#438） */
function useFastestAi(version: Version): Run | null {
  const [fastestAi, setFastestAi] = useState<Run | null>(null)
  useEffect(() => {
    if (version !== DEFAULT_VERSION) return
    let alive = true
    loadCatalog(COLLECTION_VERSION)
      .then((c) => { if (alive) setFastestAi(pickFastestAiRun(c.runs) ?? null) })
      .catch((e) => console.error(e))
    return () => { alive = false }
  }, [version])
  return fastestAi
}

export default function Preview() {
  const [initial] = useState(() => new URLSearchParams(location.search))
  const version = parseVersion(initial.get('v'))
  const real = isRealScale(version)

  const [data, setData] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [runId, setRunId] = useState('')
  const [courseId, setCourseId] = useState('')
  const [lapData, setLapData] = useState<LapData | null>(null)
  const fastestAi = useFastestAi(version)
  const lapsCache = useRef<Record<string, Laps>>({})

  // 結果の一覧とコースを読む
  useEffect(() => {
    let alive = true
    loadPlayableCatalog(version)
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
  const source = sourceVersion(version, courseId)
  const shownLap = lapData?.runId === runId && lapData.course === course ? lapData.lap : undefined

  // 選んだ結果の走行を読み込み、頭から再生する。選択は、アドレスにも反映する
  useEffect(() => {
    if (!run || !course) return
    if (run.unmeasured) { // 走行のデータが無い（#339）。読みに行かず、「未計測」と出す
      history.replaceState(null, '', `?${buildQuery(version, courseId, runId)}`)
      return
    }
    let alive = true
    const key = `${runId}:${source}`
    const load = lapsCache.current[key]
      ? Promise.resolve(lapsCache.current[key])
      : getJson<Laps>(`results/${runId}/laps_${source}.json`).then((l) => (lapsCache.current[key] = l))
    load
      .then((l) => {
        if (!alive) return
        setLapData({ runId, course, dt: l.dt, lap: l.laps[courseId] })
        history.replaceState(null, '', `?${buildQuery(version, courseId, runId)}`)
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [run, runId, course, courseId, version, source])

  if (error) return <div id="msg">データを読み込めませんでした。</div>

  return (
    <>
      <div className="sub" id="sub">{subtitle(run, course, shownLap)}</div>
      <Stage run={run} course={course} lapData={lapData} body={data?.body ?? 18} real={real} />
      <div className="pick" id="courses-label">コース</div>
      <div className="ctl-row chips" id="courses" role="group" aria-labelledby="courses-label" style={{ marginTop: 0 }}>
        {data?.bench.map((c) => (
          <button key={c.id} data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => setCourseId(c.id)}>{shortLabel(c)}</button>
        ))}
      </div>
      <CollectionLink version={version} />
      <ModelButtons data={data} runId={runId} setRunId={setRunId} fastestAi={fastestAi} courseId={courseId} />
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{courseInfo(version, courseId)}</div>
      <a id="info-link" className="info-link" href={`info.html?${buildQuery(source, courseId, runId)}`}>コースとモデルの情報 →</a>
      <div className="info version" id="version">{`バージョン ${APP_VERSION} ／ 更新 ${BUILD_TIME ? formatJst(BUILD_TIME, false) : '-'}`}</div>
      <div id="msg" />
    </>
  )
}
