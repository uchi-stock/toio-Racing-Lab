import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getJson, lapSource, loadCatalog, loadPlayableCatalog, pickDefaultRun, pickFastestAiRun, resolveSelection, splitRuns, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { ARCHIVED_COURSES, ARCHIVE_VERSION, buildQuery, collectionSwitch, courseInfo, DEFAULT_VERSION, isRealScale, parseVersion, PREVIOUS_VERSION, type Version } from './lib/query'
import { UNMEASURED } from './lib/results'
import type { Course, Lap, Laps, Run } from './lib/types'
import { CourseButtons, CourseUnmeasuredNotice, ReplayStage } from './PreviewStage'
import { RunButtonLabel, RunButtons } from './RunPicker'
import { APP_VERSION, BUILD_TIME } from './lib/version'

// 以前は、ここに置いていた。画面のテストや、ほかの画面から使えるよう、lib/data.ts へ移した
export { pickDefaultRun }

/** その版で計測していないモデルを選んだときの案内（#339）。これまでの走りは、アーカイブ（v7）にあるコースでだけ見られる（#688） */
function UnmeasuredNotice({ runId, courseId }: { runId: string; courseId: string }) {
  return (
    <div className="info" id="unmeasured" role="status">
      このモデルは、今の3コースでは、まだ計測していません（{UNMEASURED}）。
      {ARCHIVED_COURSES.includes(courseId) && <a className="info-link" href={`?${buildQuery(ARCHIVE_VERSION, courseId, runId)}`}>これまでの走り（{ARCHIVE_VERSION}）を見る →</a>}
    </div>
  )
}

/** 1行の説明（モデル・コース・タイム）。読み込み中・失敗時は、その旨 */
function subtitle(run: Run | undefined, course: Course | undefined, lap: Lap | undefined, courseUnmeasured = false, error = false): string {
  if (error) return 'データを読み込めませんでした'
  if (!run || !course || (!lap && !run.unmeasured && !courseUnmeasured)) return '読み込み中…'
  const measured = lap?.completed ? `${(lap.lap_time ?? 0).toFixed(2)} 秒` : '未完走（コースアウト等）'
  return `${run.name} ／ ${course.label}: ${run.unmeasured || courseUnmeasured ? UNMEASURED : measured}`
}

/** 読み込んだ走行。どのモデル・コース・版のものかも持つ（次の走行を読み込む間、別の走りと取り違えない） */
interface LapData {
  runId: string
  course: Course
  source: Version
  dt: number
  lap: Lap | undefined // そのコースの走行が無い（未計測）ときは、undefined
}

interface StageProps {
  run: Run | undefined
  course: Course | undefined
  lapData: LapData | null // 今の選択と一致する走行だけ（切替中は null。旧走行を再生しない。#477）
  loading: boolean
  error: boolean
  onRetry: () => void
  body: number
  real: boolean
}

/** 現在の表の結果で、そのコースだけ計測が無いか（走行のデータは、読みに行かない） */
const courseMissing = (run: Run | undefined, courseId: string | undefined): boolean => !!courseId && !!run?.unmeasuredCourses?.includes(courseId)

/** 走行が無いときの案内。モデルごと未計測か、そのコースだけ未計測か */
function stageNotice({ run, course, lapData, loading, error }: StageProps) {
  if (run?.unmeasured) return <UnmeasuredNotice runId={run.id} courseId={course?.id ?? ''} />
  const noLap = !error && !loading && !!lapData && !lapData.lap
  return noLap || courseMissing(run, course?.id) ? <CourseUnmeasuredNotice /> : undefined
}

/** 走行の再生。計測していないモデルでは、その案内。切替中は読み込み中表示で、旧走行を再生しない（#477） */
function Stage(props: StageProps) {
  const { lapData, loading, error, onRetry, body, real } = props
  return (
    <ReplayStage
      course={lapData?.course} lap={lapData?.lap} dt={lapData?.dt ?? 0} body={body} real={real}
      loading={loading || !lapData} error={error} onRetry={onRetry} unmeasured={stageNotice(props)}
      loop // プレビューは、最後まで再生したら、約1秒止めて、繰り返す（#679）
    />
  )
}

/**
 * プレビューの上に出す案内。参考（旧い条件）の再生中は、その旨（#628）。
 * 無効なコースを指定されたときは、置き換えたことと置き換え先（#626）。最速AIの再生中は、再生するコースが別に決まるため、出さない。
 */
function Notices({ fastestActive, reference, missingCourse, courseLabel }: { fastestActive: boolean; reference: boolean; missingCourse: string | null; courseLabel: string | undefined }) {
  return (
    <>
      {fastestActive && reference && <div className="info" id="reference-notice" role="status">旧い条件（{PREVIOUS_VERSION}）の走行です。いまの条件（{DEFAULT_VERSION}）のタイムとは、比べられません。</div>}
      {!fastestActive && missingCourse && <div className="info" id="course-notice" role="status">指定されたコース（{missingCourse}）は、この版にありません。{courseLabel ?? '別のコース'}を表示しています。</div>}
    </>
  )
}

/** アーカイブと、固定コースの、行き来のリンク。コース選択のすぐ下に出す（#333） */
function CollectionLink({ version }: { version: Version }) {
  const other = collectionSwitch(version)
  return <a id="collection-link" className="info-link" href={other.href}>{other.label}</a>
}

/**
 * AI最速モデルのボタン（#438・#464）。最速AIがメインのボタンに無いときに足す。
 * ボタンにはモデル名と成績を出し（#493）、押してもアーカイブのコース画面へ遷移せず、
 * プレビュー画面のまま計測済みコースの走行を再生する。
 * 今のコースで計測済みならそのコース、次に今の版にもあるコース、最後に最初の計測済みコースで再生する。
 */
function FastestAiButton({ run, active, courseId, reference, onPlay }: { run: Run; active: boolean; courseId: string; reference: boolean; onPlay: () => void }) {
  return (
    <button id="fastest-ai" type="button" role="radio" aria-checked={active} data-run={run.id} data-reference={reference ? 'true' : undefined} className={active ? 'on' : ''} onClick={onPlay}>
      {reference && <span className="reference-badge">参考・旧い条件</span>}
      <RunButtonLabel run={run} courseId={courseId} />
    </button>
  )
}

/** 最速AIを再生するコース。今のコースで計測済みならそのコース、次に今の画面にもある計測済みコース */
function fastestCourse(run: Run, courseId: string, bench: Course[], collectionBench: Course[]): Course | undefined {
  const measured = Object.entries(run.summary.lap_times ?? {}).filter(([, t]) => t != null).map(([id]) => id)
  const id = measured.includes(courseId) ? courseId : measured.find((m) => bench.some((c) => c.id === m)) ?? measured[0]
  return bench.find((c) => c.id === id) ?? collectionBench.find((c) => c.id === id)
}

/** モデル選択。最速AIがメインのボタンに無いときは、AI最速ボタンを足す（#438） */
function ModelButtons({ data, runId, setRunId, courseId, fastestAi, fastestReference, fastestActive, onFastest }: {
  data: Catalog | null; runId: string; setRunId: (id: string) => void; courseId: string
  fastestAi: Run | null; fastestReference: boolean; fastestActive: boolean; onFastest: () => void
}) {
  // 参考（旧い条件）の最速は、同じIDのモデルが、今の版のボタンに「未計測」で並ぶことがあるため、必ず足す（#628）
  const extra = fastestAi && data && (fastestReference || !splitRuns(data.runs).main.some((r) => r.id === fastestAi.id))
    ? <FastestAiButton run={fastestAi} active={fastestActive} courseId={courseId} reference={fastestReference} onPlay={onFastest} />
    : undefined
  return (
    <>
      <div className="pick" id="model-label">モデル</div>
      <RunButtons id="model" runs={data?.runs ?? []} value={runId} onChange={setRunId} courseId={courseId} extra={extra} />
    </>
  )
}

/** AI最速ボタンの最速AI。source は、その走行を読む版（現在の版は、コースごとに lapSource で決まる）。reference が真なら、旧い条件（v8）の参考（#628） */
interface FastestAi { run: Run; bench: Course[]; source: Version; reference: boolean }

/**
 * AI最速ボタン用の最速AI（v9だけ。#438・#464）。走行履歴と同じ5コースの合計で選ぶ（#632）。
 * 今の版（コース集を含む）に、計測済みのAIが1件も無いときだけ、旧い条件（v8）の最速AIを、参考として出す（読めなくても、プレビュー自体は出す）。
 * 後から、今の版で計測済みのAIが現れたら、参考は出なくなり、通常の最速ボタンに入れ替わる（#628）。
 */
function useFastestAi(version: Version, data: Catalog | null): FastestAi | null {
  const [previous, setPrevious] = useState<FastestAi | null>(null)
  const current = useMemo<FastestAi | null>(() => {
    const run = version === DEFAULT_VERSION && data ? pickFastestAiRun(data.runs) : undefined
    return run && data ? { run, bench: data.bench, source: DEFAULT_VERSION, reference: false } : null
  }, [version, data])
  useEffect(() => {
    if (version !== DEFAULT_VERSION || !data || current) return
    let alive = true
    loadCatalog(PREVIOUS_VERSION)
      .then((c) => {
        const old = pickFastestAiRun(c.runs.filter((r) => !r.unmeasured))
        if (alive && old) setPrevious({ run: old, bench: c.bench, source: PREVIOUS_VERSION, reference: true })
      })
      .catch((e) => console.error(e))
    return () => { alive = false }
  }, [version, data, current])
  return current ?? previous
}

/**
 * AI最速ボタンの再生状態（#464）。押しても遷移せず、この画面で再生する。
 * アドレスに fastest=1 があるときは、開いた時点で最速AIを再生する。
 */
function useFastestPlay(version: Version, initial: URLSearchParams, data: Catalog | null, courseId: string) {
  const fastestAi = useFastestAi(version, data)
  const [on, setOn] = useState(() => initial.get('fastest') === '1')
  const [playCourseId, setPlayCourseId] = useState('')
  const active = on && !!fastestAi && !!data
  const course = active
    ? fastestCourse(fastestAi.run, playCourseId || courseId, data.bench, fastestAi.bench)
    : undefined
  const play = () => {
    if (!fastestAi || !data) return
    const target = fastestCourse(fastestAi.run, courseId, data.bench, fastestAi.bench)
    if (target) { setPlayCourseId(target.id); setOn(true) }
  }
  // 再生中に計測済みコースを選んだら、そのコースで再生を続ける。未計測なら通常の選択に戻る
  const selectCourse = (id: string, fallback: (id: string) => void) => {
    if (active && fastestAi.run.summary.lap_times?.[id] != null) { setPlayCourseId(id); return }
    setOn(false); fallback(id)
  }
  return {
    fastestAi, active, run: active ? fastestAi.run : undefined, course, play, selectCourse, stop: () => setOn(false),
    source: fastestAi?.source ?? DEFAULT_VERSION, reference: !!fastestAi?.reference,
  }
}

/** 結果の一覧とコースを読む。最初の選択はアドレスから決める。失敗時は再試行でき、選択は保つ（#477） */
function useCatalog(version: Version, initial: URLSearchParams) {
  const [data, setData] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [runId, setRunId] = useState('')
  const [courseId, setCourseId] = useState('')
  const [missingCourse, setMissingCourse] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const loaded = useRef(false)
  useEffect(() => {
    let alive = true
    loadPlayableCatalog(version)
      .then((c) => {
        if (!alive) return
        setData(c)
        if (!loaded.current) { // 再試行の読み直しでは、今の選択をアドレスの初期値へ戻さない
          loaded.current = true
          const sel = resolveSelection(initial, c)
          setRunId(sel.runId); setCourseId(sel.courseId); setMissingCourse(sel.missingCourse)
        }
      })
      .catch((e) => { console.error(e); if (alive) setError(true) })
    return () => { alive = false }
  }, [version, initial, reloadKey])
  // reloadKeyの変化で、一覧と走行の両方の読み込みをやり直す
  const retry = useCallback(() => { setError(false); setReloadKey((k) => k + 1) }, [])
  return { data, error, setError, retry, reloadKey, runId, setRunId, courseId, setCourseId, missingCourse, clearMissingCourse: () => setMissingCourse(null) }
}

interface LapArgs {
  version: Version; run: Run | undefined; course: Course | undefined
  runId: string; courseId: string; shownRunId: string; shownCourseId: string
  source: Version; fastestActive: boolean; reloadKey: number; onError: () => void
}

/** 選んだ結果の走行を読み込み、頭から再生する。選択はアドレスにも反映する */
function useLap({ version, run, course, runId, courseId, shownRunId, shownCourseId, source, fastestActive, reloadKey, onError }: LapArgs) {
  const [lapData, setLapData] = useState<LapData | null>(null)
  const cache = useRef<Record<string, Laps>>({})
  useEffect(() => {
    if (!run || !course) return
    // アドレスは、走行の読み込みを待たずに、直す。選び直した直後の「共有」（#681）が、前の選択のアドレスにならないようにする
    // 最速AIの再生中も版は変えず、この画面のアドレスに fastest=1 を付ける（#464）
    const q = new URLSearchParams(buildQuery(version, shownCourseId, shownRunId))
    if (fastestActive) q.set('fastest', '1')
    history.replaceState(null, '', `?${q.toString()}`)
    if ((run.unmeasured && !fastestActive) || courseMissing(run, course.id)) return // 走行のデータが無い（#339）。読みに行かず、「未計測」と出す
    let alive = true
    const key = `${shownRunId}:${source}`
    const load = cache.current[key] ? Promise.resolve(cache.current[key])
      : getJson<Laps>(`results/${shownRunId}/laps_${source}.json`).then((l) => (cache.current[key] = l))
    load.then((l) => {
      if (!alive) return
      setLapData({ runId: shownRunId, course, source, dt: l.dt, lap: l.laps[shownCourseId] })
    }).catch((e) => { console.error(e); if (alive) onError() })
    return () => { alive = false }
  }, [run, runId, course, courseId, version, source, fastestActive, shownRunId, shownCourseId, reloadKey, onError])
  return lapData
}

/** 今の選択と一致する走行だけを盤面に出す。切替中は null で、旧走行を新しい走行として再生しない（#477） */
function shownLapData(lapData: LapData | null, runId: string, course: Course | undefined, source: Version): LapData | null {
  return lapData?.runId === runId && lapData.course === course && lapData.source === source ? lapData : null
}

/** そのコースが未計測か・走行を読み込み中か。未計測のコースは、読みに行かないので、読み込み中にしない */
function lapState(run: Run | undefined, courseId: string, shown: LapData | null) {
  const missing = courseMissing(run, courseId)
  return { courseUnmeasured: missing || (!!shown && !shown.lap), loading: !run?.unmeasured && !missing && !shown }
}

/** 画面に出すモデル・コース（最速AIの再生中はそちら）。選択の操作もここで束ねる */
function useShown(version: Version, initial: URLSearchParams, catalog: ReturnType<typeof useCatalog>) {
  const { data, runId, setRunId, courseId, setCourseId, setError, reloadKey } = catalog
  const fastest = useFastestPlay(version, initial, data, courseId)
  const course = fastest.course ?? data?.bench.find((c) => c.id === courseId)
  const run = fastest.run ?? data?.runs.find((r) => r.id === runId)
  const shownRunId = run?.id ?? runId
  const shownCourseId = course?.id ?? courseId
  const source = lapSource(fastest.active ? fastest.source : version, shownCourseId, run)
  // 毎描画で変わる関数を渡すと、走行読み込みが繰り返されて画面が固まるため、固定する
  const onError = useCallback(() => setError(true), [setError])
  const lapData = useLap({
    version, run, course, runId, courseId, shownRunId, shownCourseId, source,
    fastestActive: fastest.active, reloadKey, onError,
  })
  const shown = shownLapData(lapData, shownRunId, course, source)
  const shownLap = shown?.lap
  return {
    fastest, course, run, shownRunId, shownCourseId, source, lapData: shown, shownLap, ...lapState(run, shownCourseId, shown),
    selectCourse: (id: string) => { setError(false); catalog.clearMissingCourse(); fastest.selectCourse(id, setCourseId) },
    selectRun: (id: string) => { setError(false); fastest.stop(); setRunId(id) },
    playFastest: () => { setError(false); fastest.play() },
  }
}

export default function Preview() {
  const [initial] = useState(() => new URLSearchParams(location.search))
  const version = parseVersion(initial.get('v'))
  const catalog = useCatalog(version, initial)
  const { data, error, retry, runId, courseId, missingCourse } = catalog
  const shown = useShown(version, initial, catalog)
  const { fastest, course, run, shownRunId, shownCourseId, source, lapData, shownLap, courseUnmeasured, loading } = shown

  // 一覧自体を読めないときは、再試行できる表示だけを出す（#477）
  if (error && !data) {
    return (
      <div id="msg" role="alert">
        <p>データを読み込めませんでした。</p>
        <button id="retry" type="button" onClick={retry}>再試行</button>
      </div>
    )
  }

  return (
    <div className="preview-screen">
      <div className="sub" id="sub">{subtitle(run, course, shownLap, courseUnmeasured, error)}</div>
      <Notices fastestActive={fastest.active} reference={fastest.reference} missingCourse={missingCourse} courseLabel={course?.label} />
      <Stage run={run} course={course} lapData={lapData} loading={loading} error={error} onRetry={retry} body={data?.body ?? 18} real={isRealScale(version)} />
      <CourseButtons bench={data?.bench ?? []} courseId={shownCourseId} onSelect={shown.selectCourse} />
      <CollectionLink version={version} />
      <ModelButtons data={data} runId={fastest.active ? '' : runId} setRunId={shown.selectRun} courseId={shownCourseId} fastestAi={fastest.fastestAi?.run ?? null} fastestReference={fastest.reference} fastestActive={fastest.active} onFastest={shown.playFastest} />
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{courseInfo(version, courseId)}</div>
      <a id="info-link" className="info-link" href={`info.html?${buildQuery(source, shownCourseId, shownRunId)}`}>コースとモデルの情報 →</a>
      <div className="info version" id="version">{`バージョン ${APP_VERSION} ／ 更新 ${BUILD_TIME ? formatJst(BUILD_TIME, false) : '-'}`}</div>
      <div id="msg" />
    </div>
  )
}
