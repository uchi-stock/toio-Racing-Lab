import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ASPECT, makeEdges, makeView, paintCar, paintCourse, paintTrail } from './lib/course'
import { getJson, loadCatalog, pickDefaultRun, resolveSelection, type Catalog } from './lib/data'
import { formatJst } from './lib/format'
import { MM_PER_UNIT, VERSION_INFO, buildQuery, isRealScale, parseVersion } from './lib/query'
import type { Lap, Laps } from './lib/types'
import { APP_VERSION, BUILD_TIME } from './lib/version'

const RATES = [0.5, 1, 2, 4]
const shortLabel = (c: { label: string }) => c.label.replace('易しい', '易').replace('標準', '標').replace('難しい', '難')

// 以前は、ここに置いていた。画面のテストや、ほかの画面から使えるよう、lib/data.ts へ移した
export { pickDefaultRun }

export default function Preview() {
  const initial = useRef(new URLSearchParams(location.search)).current
  const version = parseVersion(initial.get('v'))
  const real = isRealScale(version)

  const [data, setData] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [runId, setRunId] = useState('')
  const [courseId, setCourseId] = useState('')
  const [lapData, setLapData] = useState<{ dt: number; lap: Lap } | null>(null)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [resized, setResized] = useState(0)
  const frameRef = useRef(0)
  const lapsCache = useRef<Record<string, Laps>>({})
  const canvasRef = useRef<HTMLCanvasElement>(null)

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
  const edges = useMemo(() => (course ? makeEdges(course) : null), [course])
  const view = useMemo(() => (course ? makeView(course) : null), [course])

  const moveTo = useCallback((f: number) => {
    frameRef.current = f
    setFrame(f)
  }, [])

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
        moveTo(0)
        setPlaying(true)
        history.replaceState(null, '', `?${buildQuery(version, courseId, runId)}`)
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => {
      alive = false
    }
  }, [data, runId, courseId, version, moveTo])

  // 再生
  useEffect(() => {
    if (!playing || !lapData) return
    const max = lapData.lap.frames.length - 1
    let last = performance.now()
    let raf = 0
    const step = (now: number) => {
      // rAFの時刻は、記録した時刻より少し前になることがあるため、0以上に丸める
      const next = Math.min(max, frameRef.current + (Math.max(0, now - last) / 1000) * rate / lapData.dt)
      last = now
      moveTo(next)
      if (next >= max) setPlaying(false)
      else raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, rate, lapData, moveTo])

  // 画面の大きさが変わったら、描き直す
  useEffect(() => {
    const onResize = () => setResized((n) => n + 1)
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])

  // 描画
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv || !course || !edges || !view || !lapData || !data) return
    const dpr = window.devicePixelRatio || 1
    cv.width = Math.round(cv.clientWidth * dpr)
    cv.height = Math.round(cv.width / ASPECT)
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const f = lapData.lap.frames
    const fi = Math.floor(frame)
    paintCourse(ctx, course, edges, view, cv.width, cv.height)
    paintTrail(ctx, view, cv.width, cv.height, f, fi)
    paintCar(ctx, view, cv.width, cv.height, f[fi][0], f[fi][1], f[fi][2], data.body)
  }, [course, edges, view, lapData, frame, data, resized])

  if (error) return <div id="msg">データを読み込めませんでした。</div>

  const frames = lapData?.lap.frames
  const max = frames ? frames.length - 1 : 0
  const fi = Math.floor(frame)
  const dt = lapData?.dt ?? 0.05
  const speed = frames && fi ? Math.hypot(frames[fi][0] - frames[fi - 1][0], frames[fi][1] - frames[fi - 1][1]) / dt : 0
  const atEnd = !!frames && frame >= max
  const playLabel = playing ? '⏸ 一時停止' : atEnd ? '↻ もう一度' : '▶ 再生'

  return (
    <>
      <div className="sub" id="sub">
        {run && course && lapData
          ? `${run.name} ／ ${course.label}: ` + (lapData.lap.completed ? `${(lapData.lap.lap_time ?? 0).toFixed(2)} 秒` : '未完走（コースアウト等）')
          : '読み込み中…'}
      </div>
      <canvas id="cv" ref={canvasRef} />
      <input
        type="range" id="seek" min={0} max={max} value={fi} aria-label="再生位置"
        onChange={(e) => { setPlaying(false); moveTo(Number(e.target.value)) }}
      />
      <div className="stat">
        <span id="time">{`${(fi * dt).toFixed(1)} / ${(max * dt).toFixed(1)} 秒`}</span>
        <span id="speed">{real ? `速度 ${(speed * MM_PER_UNIT).toFixed(0)} mm/秒（最高 350）` : `速度 ${speed.toFixed(0)}`}</span>
      </div>
      <div className="ctl-row">
        <button id="play" onClick={() => { if (!playing && atEnd) moveTo(0); setPlaying(!playing) }}>{playLabel}</button>
        {RATES.map((r) => (
          <button key={r} data-rate={r} className={r === rate ? 'on' : ''} onClick={() => setRate(r)}>{r}x</button>
        ))}
      </div>
      <label className="pick">コース</label>
      <div className="ctl-row chips" id="courses" style={{ marginTop: 0 }}>
        {data?.bench.map((c) => (
          <button key={c.id} data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => setCourseId(c.id)}>{shortLabel(c)}</button>
        ))}
      </div>
      <label className="pick" htmlFor="model">モデル</label>
      <select id="model" value={runId} onChange={(e) => setRunId(e.target.value)}>
        {data?.runs.map((r) => (
          <option key={r.id} value={r.id}>{r.name}</option>
        ))}
      </select>
      <div className="info" id="verinfo" style={{ marginTop: 8 }}>{VERSION_INFO[version]}</div>
      <a id="info-link" className="info-link" href={`info.html?${buildQuery(version, courseId, runId)}`}>コースとモデルの情報 →</a>
      <div className="info version" id="version">{`バージョン ${APP_VERSION} ／ 更新 ${BUILD_TIME ? formatJst(BUILD_TIME, false) : '-'}`}</div>
      <div id="msg" />
    </>
  )
}
