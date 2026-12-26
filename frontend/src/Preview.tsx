import { useCallback, useEffect, useRef, useState } from 'react'
import { getJson, loadCatalog, loadPlayableCatalog, pickDefaultRun, pickFastestAiRun, resolveSelection, splitRuns, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { ARCHIVE_VERSION, buildQuery, COLLECTION_VERSION, collectionSwitch, courseInfo, DEFAULT_VERSION, isRealScale, parseVersion, sourceVersion, type Version } from './lib/query'
import { UNMEASURED } from './lib/results'
import type { Course, Lap, Laps, Run } from './lib/types'
import ReplayPlayer from './ReplayPlayer'
import { RunButtonLabel, RunButtons } from './RunPicker'
import StageFrame from './StageFrame'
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

/** そのコースだけ計測していないモデルを選んだときの案内（コース集に後から足したコース。PPOのモデルが無い場合） */
function CourseUnmeasuredNotice() {
  return (
    <div className="info" id="unmeasured" role="status">
      このモデルは、このコースでは、まだ計測していません（{UNMEASURED}）。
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

/** 盤面の骨組み（読み込み中・失敗時）。旧走行は出さず、盤面上で状態が分かる表示にする（#477） */
function StagePlaceholder({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  return (
    <StageFrame>
      <div className="preview-stage" aria-busy={!error}>
        <canvas id="cv" aria-hidden="true" />
        {error
          ? (
            <div className="preview-overlay preview-error" role="alert">
              <p>データを読み込めませんでした。</p>
              <button id="retry" type="button" onClick={onRetry}>再試行</button>
            </div>
          )
          : <div className="preview-overlay preview-loading" role="status">読み込み中…</div>}
      </div>
    </StageFrame>
  )
}

/** 走行の再生。計測していないモデルでは、その案内。切替中は読み込み中表示で、旧走行を再生しない（#477） */
function Stage({ run, course, lapData, loading, error, onRetry, body, real }: StageProps) {
  if (run?.unmeasured) return <StageFrame><UnmeasuredNotice runId={run.id} courseId={course?.id ?? ''} /></StageFrame>
  if (error || loading || !lapData) return <StagePlaceholder error={error} onRetry={onRetry} />
  if (!lapData.lap) return <StageFrame><CourseUnmeasuredNotice /></StageFrame>
  return <ReplayPlayer course={lapData.course} lap={lapData.lap} dt={lapData.dt} body={body} real={real} overlayPlay />
}

/** アーカイブ（コース集の画面）と、固定コースの、行き来のリンク。コース選択のすぐ下に出す（#333） */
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
function FastestAiButton({ run, active, courseId, onPlay }: { run: Run; active: boolean; courseId: string; onPlay: () => void }) {
  return (
    <button id="fastest-ai" type="button" role="radio" aria-checked={active} data-run={run.id} className={active ? 'on' : ''} onClick={onPlay}>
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
function ModelButtons({ data, runId, setRunId, courseId, fastestAi, fastestActive, onFastest }: {
  data: Catalog | null; runId: string; setRunId: (id: string) => void; courseId: string
  fastestAi: Run | null; fastestActive: boolean; onFastest: () => void
}) {
  const extra = fastestAi && data && !splitRuns(data.runs).main.some((r) => r.id === fastestAi.id)
    ? <FastestAiButton run={fastestAi} active={fastestActive} courseId={courseId} onPlay={onFastest} />
    : undefined
  return (
    <>
      <div className="pick" id="model-label">モデル</div>
      <RunButtons id="model" runs={data?.runs ?? []} value={runId} onChange={setRunId} courseId={courseId} extra={extra} />
      {/* 走行履歴はトップのタブから外し、アーカイブ（過去のモデル）の記載があった場所に置く（#462） */}
      <a id="results-link" className="info-link" href="results.html">走行履歴 →</a>
    </>
  )
}

/** AI最速ボタン用に、コース集（k1）の計測から最速AIとコース形状を読む（v8だけ。読めなくても、プレビュー自体は出す。#438・#464） */
function useFastestAi(version: Version): { run: Run; bench: Course[] } | null {
  const [fastestAi, setFastestAi] = useState<{ run: Run; bench: Course[] } | null>(null)
  useEffect(() => {
    if (version !== DEFAULT_VERSION) return
    let alive = true
    loadCatalog(COLLECTION_VERSION)
      .then((c) => {
        const run = pickFastestAiRun(c.runs)
        if (alive && run) setFastestAi({ run, bench: c.bench })
      })
      .catch((e) => console.error(e))
    return () => { alive = false }
  }, [version])
  return fastestAi
}

/**
 * AI最速ボタンの再生状態（#464）。押しても遷移せず、この画面で再生する。
 * アドレスに fastest=1 があるときは、開いた時点で最速AIを再生する。
 */
function useFastestPlay(version: Version, initial: URLSearchParams, data: Catalog | null, courseId: string) {
  const fastestAi = useFastestAi(version)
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
  return { fastestAi, active, run: active ? fastestAi.run : undefined, course, play, selectCourse, stop: () => setOn(false) }
}

/** 結果の一覧とコースを読む。最初の選択はアドレスから決める。失敗時は再試行でき、選択は保つ（#477） */
function useCatalog(version: Version, initial: URLSearchParams) {
  const [data, setData] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [runId, setRunId] = useState('')
  const [courseId, setCourseId] = useState('')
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
          setRunId(sel.runId); setCourseId(sel.courseId)
        }
      })
      .catch((e) => { console.error(e); if (alive) setError(true) })
    return () => { alive = false }
  }, [version, initial, reloadKey])
  // reloadKeyの変化で、一覧と走行の両方の読み込みをやり直す
  const retry = useCallback(() => { setError(false); setReloadKey((k) => k + 1) }, [])
  return { data, error, setError, retry, reloadKey, runId, setRunId, courseId, setCourseId }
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
    if (run.unmeasured && !fastestActive) { // 走行のデータが無い（#339）。読みに行かず、「未計測」と出す
      history.replaceState(null, '', `?${buildQuery(version, courseId, runId)}`)
      return
    }
    let alive = true
    const key = `${shownRunId}:${source}`
    const load = cache.current[key] ? Promise.resolve(cache.current[key])
      : getJson<Laps>(`results/${shownRunId}/laps_${source}.json`).then((l) => (cache.current[key] = l))
    load.then((l) => {
      if (!alive) return
      setLapData({ runId: shownRunId, course, source, dt: l.dt, lap: l.laps[shownCourseId] })
      // 最速AIの再生中も版は変えず、この画面のアドレスに fastest=1 を付ける（#464）
      const q = new URLSearchParams(buildQuery(version, shownCourseId, shownRunId))
      if (fastestActive) q.set('fastest', '1')
      history.replaceState(null, '', `?${q.toString()}`)
    }).catch((e) => { console.error(e); if (alive) onError() })
    return () => { alive = false }
  }, [run, runId, course, courseId, version, source, fastestActive, shownRunId, shownCourseId, reloadKey, onError])
  return lapData
}

/** コース選択のボタン */
function CourseButtons({ bench, courseId, onSelect }: { bench: Course[]; courseId: string; onSelect: (id: string) => void }) {
  return (
    <>
      <div className="pick" id="courses-label">コース</div>
      <div className="ctl-row chips" id="courses" role="group" aria-labelledby="courses-label" style={{ marginTop: 0 }}>
        {bench.map((c) => (
          <button key={c.id} data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => onSelect(c.id)}>{shortLabel(c)}</button>
        ))}
      </div>
    </>
  )
}

/** 今の選択と一致する走行だけを盤面に出す。切替中は null で、旧走行を新しい走行として再生しない（#477） */
function shownLapData(lapData: LapData | null, runId: string, course: Course | undefined, source: Version): LapData | null {
  return lapData?.runId === runId && lapData.course === course && lapData.source === source ? lapData : null
}

/** 画面に出すモデル・コース（最速AIの再生中はそちら）。選択の操作もここで束ねる */
function useShown(version: Version, initial: URLSearchParams, catalog: ReturnType<typeof useCatalog>) {
  const { data, runId, setRunId, courseId, setCourseId, setError, reloadKey } = catalog
  const fastest = useFastestPlay(version, initial, data, courseId)
  const course = fastest.course ?? data?.bench.find((c) => c.id === courseId)
  const run = fastest.run ?? data?.runs.find((r) => r.id === runId)
  const shownRunId = run?.id ?? runId
  const shownCourseId = course?.id ?? courseId
  const source = fastest.active ? COLLECTION_VERSION : sourceVersion(version, courseId)
  // 毎描画で変わる関数を渡すと、走行読み込みが繰り返されて画面が固まるため、固定する
  const onError = useCallback(() => setError(true), [setError])
  const lapData = useLap({
    version, run, course, runId, courseId, shownRunId, shownCourseId, source,
    fastestActive: fastest.active, reloadKey, onError,
  })
  const shown = shownLapData(lapData, shownRunId, course, source)
  const shownLap = shown?.lap
  const courseUnmeasured = !!shown && !shown.lap
  const loading = !run?.unmeasured && !shown
  return {
    fastest, course, run, shownRunId, shownCourseId, source, lapData: shown, shownLap, courseUnmeasured, loading,
    selectCourse: (id: string) => { setError(false); fastest.selectCourse(id, setCourseId) },
    selectRun: (id: string) => { setError(false); fastest.stop(); setRunId(id) },
    playFastest: () => { setError(false); fastest.play() },
  }
}

export default function Preview() {
  const [initial] = useState(() => new URLSearchParams(location.search))
  const version = parseVersion(initial.get('v'))
  const catalog = useCatalog(version, initial)
  const { data, error, retry, runId, courseId } = catalog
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
    <>
      <div className="sub" id="sub">{subtitle(run, course, shownLap, courseUnmeasured, error)}</div>
      <Stage run={run} course={course} lapData={lapData} loading={loading} error={error} onRetry={retry} body={data?.body ?? 18} real={isRealScale(version)} />
      <CourseButtons bench={data?.bench ?? []} courseId={shownCourseId} onSelect={shown.selectCourse} />
      <CollectionLink version={version} />
      <ModelButtons data={data} runId={fastest.active ? '' : runId} setRunId={shown.selectRun} courseId={shownCourseId} fastestAi={fastest.fastestAi?.run ?? null} fastestActive={fastest.active} onFastest={shown.playFastest} />
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{courseInfo(version, courseId)}</div>
      <a id="info-link" className="info-link" href={`info.html?${buildQuery(source, shownCourseId, shownRunId)}`}>コースとモデルの情報 →</a>
      <div className="info version" id="version">{`バージョン ${APP_VERSION} ／ 更新 ${BUILD_TIME ? formatJst(BUILD_TIME, false) : '-'}`}</div>
      <div id="msg" />
    </>
  )
}
