import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ASPECT, makeEdges, makeView, paintCar, paintCourse, paintTrail } from './lib/course'
import { getJson, loadCatalog, type Catalog } from './lib/data'
import {
  DEFAULT_VEHICLE, DT, createGame, ghostFrame, pickDefaultGhost, prepareTrack, resultLines, startGame, stepGame, timeText,
  type Game, type Ghost, type Line,
} from './lib/play'
import { MM_PER_UNIT } from './lib/query'
import type { Laps } from './lib/types'
import RunPicker from './RunPicker'
import { RequireLogin } from './LoginButton'
import Shell from './Shell'

const START_LABEL = '▶ スタート（3秒前から）'
const AGAIN_LABEL = '↻ もう一度'
const bestKey = (courseId: string) => `toio-best-${courseId}`

function readBest(courseId: string): number | null {
  const v = parseFloat(localStorage.getItem(bestKey(courseId)) ?? '')
  return Number.isFinite(v) ? v : null
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v))

/** 左右のモーターのパッド。上に押すと前進、下に押すと後退。離すと止まる。 */
function Pad({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (v: number) => void }) {
  const dragging = useRef(false)
  const fromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return clamp(-((e.clientY - r.top) / r.height - 0.5) / 0.38)
  }
  const release = () => {
    dragging.current = false
    onChange(0)
  }
  return (
    <div
      className="pad"
      id={id}
      onPointerDown={(e) => {
        dragging.current = true
        e.currentTarget.setPointerCapture?.(e.pointerId)
        onChange(fromEvent(e))
        e.preventDefault()
      }}
      onPointerMove={(e) => {
        if (dragging.current) onChange(fromEvent(e))
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <span>{label}</span>
      <div className="mid" />
      <div className="knob" style={{ top: `${50 - value * 38}%` }} />
    </div>
  )
}

const renderLine = (line: Line) => line.map((seg, i) => (typeof seg === 'string' ? seg : <b key={i}>{seg.b}</b>))

/** 手動運転（人が走る。AIと勝負）。結果のデータは、固定コースの版 v5 を使う。ログインが要る（#55）。 */
export default function Play() {
  return (
    <Shell active="play">
      <RequireLogin what="手動運転">
        <PlayGame />
      </RequireLogin>
    </Shell>
  )
}

function PlayGame() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [courseId, setCourseId] = useState('')
  const [ghostId, setGhostId] = useState('')
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [ui, setUi] = useState({ time: '0.00 秒', banner: '' })
  const [result, setResult] = useState<Line[]>([])
  const [label, setLabel] = useState(START_LABEL)
  const [best, setBest] = useState<number | null>(null)
  const [pads, setPads] = useState<[number, number]>([0, 0])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<Game | null>(null)
  const inputRef = useRef<[number, number]>([0, 0])
  const ghostRef = useRef<Ghost | null>(null)
  const reportedRef = useRef(false)
  const lapsCache = useRef<Record<string, Laps>>({})

  const course = useMemo(() => catalog?.bench.find((c) => c.id === courseId) ?? null, [catalog, courseId])
  const track = useMemo(() => (course ? prepareTrack(course) : null), [course])
  const edges = useMemo(() => (course ? makeEdges(course) : null), [course])
  const view = useMemo(() => (course ? makeView(course) : null), [course])
  const vehicle = catalog?.vehicle ?? DEFAULT_VEHICLE

  // 動作確認用（画面の操作には使わない）。公開後の確認スクリプトが使う
  const trackRef = useRef(track)
  const courseRef = useRef(course)
  useEffect(() => {
    trackRef.current = track
    courseRef.current = course
  }, [track, course])
  const resetGame = useCallback(() => {
    if (!trackRef.current) return
    gameRef.current = createGame(trackRef.current)
    reportedRef.current = false
    setResult([])
  }, [])
  const start = useCallback(() => {
    if (!trackRef.current) return
    gameRef.current = startGame(trackRef.current)
    reportedRef.current = false
    setResult([])
  }, [])
  useEffect(() => {
    const hook = { setInput: (l: number, r: number) => { inputRef.current = [l, r] }, state: () => gameRef.current, course: () => courseRef.current, start, DT }
    ;(window as unknown as { __play?: typeof hook }).__play = hook
    return () => { delete (window as unknown as { __play?: typeof hook }).__play }
  }, [start])

  // データを読む
  useEffect(() => {
    let alive = true
    loadCatalog('v5')
      .then((c) => {
        if (!alive) return
        setCatalog(c)
        setCourseId(c.bench[0].id)
        setGhostId(pickDefaultGhost(c.runs).id) // 人間と勝負しやすい「人間並み」を既定にする
      })
      .catch((e) => {
        console.error(e)
        if (alive) setError(true)
      })
    return () => { alive = false }
  }, [])

  // コースを選んだら、最初から
  useEffect(() => {
    if (!course) return
    resetGame()
    setLabel(START_LABEL)
    setBest(readBest(course.id))
  }, [course, resetGame])

  // 勝負するAI（ゴースト）の走りを読む
  useEffect(() => {
    if (!catalog || !courseId) return
    let alive = true
    const run = catalog.runs.find((r) => r.id === ghostId)
    ;(async () => {
      if (!run) return null
      let laps = lapsCache.current[run.id]
      if (!laps) {
        laps = await getJson<Laps>(`results/${run.id}/laps_v5.json`)
        lapsCache.current[run.id] = laps
      }
      const lap = laps.laps[courseId]
      return lap && lap.completed ? { name: run.name, dt: laps.dt, frames: lap.frames, lapTime: lap.lap_time as number, completed: true } : null
    })()
      .then((g) => { if (alive) setGhost(g) })
      .catch((e) => { console.error(e); if (alive) setGhost(null) })
    return () => { alive = false }
  }, [catalog, courseId, ghostId])
  useEffect(() => { ghostRef.current = ghost }, [ghost])

  // 走行と描画のループ
  useEffect(() => {
    if (!track || !edges || !view || !course) return
    let raf = 0
    let last = 0
    let acc = 0
    const loop = (now: number) => {
      acc += Math.min(0.1, Math.max(0, now - last) / 1000)
      last = now
      const g = gameRef.current
      if (g) {
        while (acc >= DT) {
          stepGame(g, track, vehicle, inputRef.current)
          acc -= DT
        }
        draw(g)
        if (g.phase === 'done' && !reportedRef.current) {
          reportedRef.current = true
          const { lines, best: nb } = resultLines(g, ghostRef.current, readBest(course.id))
          if (nb != null) {
            localStorage.setItem(bestKey(course.id), String(nb))
            setBest(nb)
          }
          setResult(lines)
          setLabel(AGAIN_LABEL)
        }
        const time = timeText(g, ghostRef.current)
        setUi((u) => (u.time === time && u.banner === g.banner ? u : { time, banner: g.banner }))
      }
      raf = requestAnimationFrame(loop)
    }
    const draw = (g: Game) => {
      const cv = canvasRef.current
      const ctx = cv?.getContext('2d')
      if (!cv || !ctx) return
      const w = Math.round(cv.clientWidth * (window.devicePixelRatio || 1))
      if (!w) return
      if (cv.width !== w) {
        cv.width = w
        cv.height = Math.round(w / ASPECT)
      }
      paintCourse(ctx, course, edges, view, cv.width, cv.height)
      paintTrail(ctx, view, cv.width, cv.height, g.trail, g.trail.length - 1)
      const gh = ghostRef.current
      if (gh) {
        const f = ghostFrame(g, gh)
        paintCar(ctx, view, cv.width, cv.height, f[0], f[1], f[2], vehicle.body, '#ff9e40', 0.55)
      }
      paintCar(ctx, view, cv.width, cv.height, g.x, g.y, g.th, vehicle.body)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [track, edges, view, course, vehicle])

  // 入力（左右のパッド。パソコンのキーボードは、左 W/S、右 I/K）
  const setPad = useCallback((idx: 0 | 1, v: number) => {
    inputRef.current[idx] = v
    setPads((p) => (idx === 0 ? [v, p[1]] : [p[0], v]))
  }, [])
  useEffect(() => {
    const keys: Record<string, boolean> = {}
    const apply = () => {
      setPad(0, (keys.w ? 1 : 0) - (keys.s ? 1 : 0))
      setPad(1, (keys.i ? 1 : 0) - (keys.k ? 1 : 0))
    }
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (!'wsik'.includes(k) || k.length !== 1) return
      keys[k] = down
      apply()
    }
    const kd = onKey(true)
    const ku = onKey(false)
    addEventListener('keydown', kd)
    addEventListener('keyup', ku)
    return () => {
      removeEventListener('keydown', kd)
      removeEventListener('keyup', ku)
    }
  }, [setPad])

  if (error) return <div id="msg">データを読み込めませんでした。</div>

  const bestText = best != null ? ` ／ 自己ベスト ${best.toFixed(2)} 秒` : ''
  const sub = course
    ? `${course.label}（幅 ${course.width}＝約${Math.round(course.width * MM_PER_UNIT)}mm、全長 ${course.length}＝約${Math.round((course.length * MM_PER_UNIT) / 10)}cm）` +
      bestText
    : '読み込み中…'

  return (
    <>
      <div className="play">
        <h2 style={{ marginTop: 12 }}>人が走る（AIと勝負）</h2>
        <div className="sub" id="sub">{sub}</div>
        <canvas id="cv" ref={canvasRef} />
        <div className="stat">
          <span id="time">{ui.time}</span>
          <span id="state">{ui.banner}</span>
        </div>
        <div className="pads">
          <Pad id="padL" label="左モーター" value={pads[0]} onChange={(v) => setPad(0, v)} />
          <Pad id="padR" label="右モーター" value={pads[1]} onChange={(v) => setPad(1, v)} />
        </div>
        <div className="info">左右のパッドを、上に押すと前進、下に押すと後退します。離すと止まります。両方を上に押して直進、片方だけ押して曲がります。</div>
        <div className="ctl-row">
          <button id="go" type="button" onClick={start} disabled={!track}>{label}</button>
        </div>
        <div id="result">{result.map((line, i) => <div key={i}>{renderLine(line)}</div>)}</div>
        <h2>コース</h2>
        <div className="ctl-row" id="courses">
          {catalog?.bench.map((c) => (
            <button key={c.id} type="button" data-id={c.id} className={c.id === courseId ? 'on' : ''} onClick={() => setCourseId(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <h2>勝負するAI（ゴースト）</h2>
        <RunPicker
          id="ghost"
          runs={catalog?.runs ?? []}
          value={ghostId}
          none="なし（ひとりで走る）"
          label={(r) => `${r.name}（合計 ${r.summary.total_time ?? '-'} 秒）`}
          onChange={(id) => {
            setGhostId(id)
            if (gameRef.current && gameRef.current.phase !== 'run') resetGame()
          }}
        />
        <div className="info" style={{ marginTop: 8 }}>コースアウトすると、その場でスピンし、そのあと道路中央へ移動して再開します（合わせて2秒。タイムに加算）。回数の上限はありません（AIと同じ条件です）。</div>
      </div>
    </>
  )
}
