import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ASPECT, makeEdges, makeView, paintCar, paintCourse, paintTrail } from './lib/course'
import { MM_PER_UNIT, VERSION_INFO, buildQuery, isRealScale, parseVersion, printDir } from './lib/query'
import type { Benchmark, Course, Lap, Laps, Run } from './lib/types'

const RATES = [0.5, 1, 2, 4]
const REACTION: Record<string, string> = {
  none: '制限なし',
  fast: '速い（判断0.1秒・遅れ0.1秒）',
  human: '人間並み（判断0.25秒・遅れ0.3秒）',
}
const DEFAULT_REWARD: Record<string, number> = { progress: 1.0, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1 }

const shortLabel = (c: Course) => c.label.replace('易しい', '易').replace('標準', '標').replace('難しい', '難')

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json() as Promise<T>
}

/** 最初に見せるのは、完走したコースが多く、合計タイムが短いAI（完走が少ないものの合計は、短く見えてしまうため）。 */
export function pickDefaultRun(runs: Run[]): Run {
  const ppo = runs
    .filter((r) => r.kind === 'ppo' && r.summary.total_time != null)
    .sort((x, y) => y.summary.completed - x.summary.completed || (x.summary.total_time as number) - (y.summary.total_time as number))
  return ppo[0] ?? runs[0]
}

export default function Preview() {
  const initial = useRef(new URLSearchParams(location.search)).current
  const version = parseVersion(initial.get('v'))
  const real = isRealScale(version)

  const [data, setData] = useState<{ bench: Course[]; runs: Run[]; body: number } | null>(null)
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
    Promise.all([getJson<{ runs: Run[] }>(`results/index_${version}.json`), getJson<Benchmark>(`results/benchmark_${version}.json`)])
      .then(([idx, b]) => {
        if (!alive) return
        const runs = idx.runs
        const rid = runs.some((r) => r.id === initial.get('model')) ? (initial.get('model') as string) : pickDefaultRun(runs).id
        const cid = b.courses.some((c) => c.id === initial.get('course')) ? (initial.get('course') as string) : b.courses[0].id
        setData({ bench: b.courses, runs, body: b.vehicle?.body ?? 18 })
        setRunId(rid)
        setCourseId(cid)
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
  const mm = (u: number) => (real ? `（約${Math.round(u * MM_PER_UNIT)}mm）` : '')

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
      <h2>コースとモデルの情報</h2>
      <div className="info" id="info">
        {course && run && <Info course={course} run={run} version={version} mm={mm} />}
      </div>
      <div id="msg" />
    </>
  )
}

function Info({ course: c, run: r, version, mm }: { course: Course; run: Run; version: ReturnType<typeof parseVersion>; mm: (u: number) => string }) {
  const dir = printDir(version)
  const rw = r.reward_config ?? {}
  return (
    <>
      <div>{`コース: ${c.label}（幅 ${c.width}${mm(c.width)}、全長 ${c.length}${mm(c.length)}、難しさの指標 ${c.min_radius_ratio}）`}</div>
      {c.note && <div>{c.note}</div>}
      {isRealScale(version) && (
        <>
          <div>
            自宅のプリンター（A4横1枚・実寸。100%で印刷）: <a href={`${dir}${c.id}-a4.pdf`}>紙用</a> / <a href={`${dir}${c.id}-a4-film.pdf`}>透明フィルム用</a>
          </div>
          <div>
            印刷サービスへの入稿用（A3横1枚・公式プレイマットの座標どおり）: <a href={`${dir}${c.id}-a3-mat.pdf`}>A3マット用PDF</a>
          </div>
          <div>どちらも、位置情報のパターンは入っていません（A3マット用は、印刷サービスが付けます）。</div>
        </>
      )}
      <div>反応の速さ: {REACTION[r.reaction ?? 'none']}</div>
      <div>操作: {r.action_mode === 'discrete' ? '選択式（実機相当の11種類）' : '連続値'}</div>
      {r.note && <div>{r.note}</div>}
      <div>登録日時: {r.created.replace('T', ' ').replace(/\+.*/, '')} (UTC)</div>
      {r.kind === 'ppo' ? (
        <>
          <div>学習: {(r.timesteps ?? 0).toLocaleString()} ステップ、{r.train_seconds} 秒、シード {r.seed}</div>
          <div>報酬の重み: {Object.keys(DEFAULT_REWARD).map((k) => `${k} ${rw[k] ?? DEFAULT_REWARD[k]}`).join(' / ')}</div>
          {r.model && <div><a href={r.model}>モデルファイル（zip）</a></div>}
        </>
      ) : (
        <div>学習なしの従来制御。AIの比較基準です。</div>
      )}
    </>
  )
}
