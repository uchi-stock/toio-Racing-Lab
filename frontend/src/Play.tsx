import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ASPECT, makeEdges, makeView, paintCar, paintCourse, paintTrail } from './lib/course'
import { getJson, lapSource, loadPlayableCatalog, type Catalog } from './lib/data'
import {
  DEFAULT_VEHICLE, DT, createGame, ghostFrame, pickDefaultGhost, prepareTrack, resultLines, startGame, stepGame, timeText,
  type Game, type Ghost, type Line, type Phase,
} from './lib/play'
import { ARCHIVE_VERSION, COLLECTION_VERSION, DEFAULT_VERSION, MM_PER_UNIT, collectionSwitch, type Version } from './lib/query'
import { playStartTone, startSignal } from './lib/startSignal'
import type { Laps } from './lib/types'
import { Pad, snapPadValue } from './PlayPad'
import RunPicker from './RunPicker'
import RemotePlayDownload from './RemotePlayDownload'
import { RequireLogin } from './LoginButton'
import Shell from './Shell'

const START_LABEL = '▶ スタート（3秒前から）'
const AGAIN_LABEL = '↻ もう一度'
const bestKey = (courseId: string) => `toio-best-${courseId}`

function readBest(courseId: string): number | null {
  const v = parseFloat(localStorage.getItem(bestKey(courseId)) ?? '')
  return Number.isFinite(v) ? v : null
}

const renderLine = (line: Line) => line.map((seg, i) => (typeof seg === 'string' ? seg : <b key={i}>{seg.b}</b>))

/** 手動運転（人が走る。AIと勝負）。結果のデータは、固定コースの現在の版（DEFAULT_VERSION）か、アーカイブ（?v=k2・?v=v7。オーバルと教習所。#688）。ログインが要る（#55）。 */
export default function Play() {
  return (
    <Shell active="play">
      <RequireLogin what="手動運転">
        <PlayGame />
      </RequireLogin>
    </Shell>
  )
}

type Vehicle = NonNullable<Catalog['vehicle']>
type BenchCourse = Catalog['bench'][number]
type Track = ReturnType<typeof prepareTrack>

/** 手動運転で使う版。アドレスが ?v=k2・?v=v7 ならアーカイブ（オーバルと教習所。#688）、それ以外は、固定コースの現在の版 */
const playVersion = (): Version => {
  const v = new URLSearchParams(location.search).get('v')
  return [COLLECTION_VERSION, ARCHIVE_VERSION].find((x) => x === v) ?? DEFAULT_VERSION
}

/** データ（固定コースの現在の版か、アーカイブ）を読む */
function useCatalog() {
  const [version] = useState(playVersion)
  const [state, setState] = useState<{ catalog: Catalog | null; error: boolean }>({ catalog: null, error: false })
  useEffect(() => {
    let alive = true
    loadPlayableCatalog(version)
      .then((c) => { if (alive) setState({ catalog: c, error: false }) })
      .catch((e) => {
        console.error(e)
        if (alive) setState({ catalog: null, error: true })
      })
    return () => { alive = false }
  }, [version])
  return { ...state, version }
}

/** 勝負するAI（ゴースト）の走りを読み、いまのゴーストを ref で返す（描画のループが読む） */
function useGhost(catalog: Catalog | null, courseId: string, ghostId: string, version: Version) {
  const ghostRef = useRef<Ghost | null>(null)
  const lapsCache = useRef<Record<string, Laps>>({})
  useEffect(() => {
    if (!catalog || !courseId) return
    let alive = true
    ghostRef.current = null // 読み込む間、前のコースのゴーストを、走らせない
    const run = catalog.runs.find((r) => r.id === ghostId)
    const source = lapSource(version, courseId, run)
    const key = `${ghostId}:${source}`
    ;(async () => {
      if (!run || run.unmeasured || run.unmeasuredCourses?.includes(courseId)) return null // 未計測（#339）は、走りのデータが無い
      let laps = lapsCache.current[key]
      if (!laps) {
        laps = await getJson<Laps>(`results/${run.id}/laps_${source}.json`)
        lapsCache.current[key] = laps
      }
      const lap = laps.laps[courseId]
      return lap && lap.completed ? { name: run.name, dt: laps.dt, frames: lap.frames, lapTime: lap.lap_time as number, completed: true } : null
    })()
      .then((g) => { if (alive) ghostRef.current = g })
      .catch((e) => { console.error(e); if (alive) ghostRef.current = null })
    return () => { alive = false }
  }, [catalog, courseId, ghostId, version])
  return ghostRef
}

/** パソコンのキーボードで、左右のパッドを動かす（左 W/S、右 I/K） */
function useKeyPads(setPad: (idx: 0 | 1, v: number) => void) {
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
}

/** 動作確認用（画面の操作には使わない）。公開後の確認スクリプトが使う */
function useDebugHook(hook: { setInput: (l: number, r: number) => void; state: () => Game | null; course: () => BenchCourse | null; start: () => void; DT: number }) {
  useEffect(() => {
    ;(window as unknown as { __play?: typeof hook }).__play = hook
    return () => { delete (window as unknown as { __play?: typeof hook }).__play }
  }, [hook])
}

interface LoopArgs {
  track: Track | null
  edges: ReturnType<typeof makeEdges> | null
  view: ReturnType<typeof makeView> | null
  course: BenchCourse | null
  vehicle: Vehicle
  gameRef: RefObject<Game | null>
  inputRef: RefObject<[number, number]>
  ghostRef: RefObject<Ghost | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  reportedRef: RefObject<boolean>
  onDone: (g: Game, courseId: string) => void
  onFrame: (g: Game) => void
}

/** 走行と描画のループ。終わったら一度だけ onDone、毎フレーム onFrame を呼ぶ */
function useGameLoop({ track, edges, view, course, vehicle, gameRef, inputRef, ghostRef, canvasRef, reportedRef, onDone, onFrame }: LoopArgs) {
  useEffect(() => {
    if (!track || !edges || !view || !course) return
    let raf = 0
    let last = 0
    let acc = 0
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
          onDone(g, course.id)
        }
        onFrame(g)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [track, edges, view, course, vehicle, gameRef, inputRef, ghostRef, canvasRef, reportedRef, onDone, onFrame])
}

interface PickerProps {
  catalog: Catalog | null
  version: Version
  courseId: string
  setCourseId: (id: string) => void
  ghostId: string
  setGhostId: (id: string) => void
  onGhostChanged: () => void
  disabled: boolean
}

/** コース選びと、勝負するAI（ゴースト）選び。開始前の折りたたみの中に置き、走行中は変えられない（#479） */
function PlayPickers({ catalog, version, courseId, setCourseId, ghostId, setGhostId, onGhostChanged, disabled }: PickerProps) {
  const other = collectionSwitch(version)
  return (
    <>
        <h2>コース</h2>
        <div className="ctl-row" id="courses">
          {catalog?.bench.map((c) => (
            <button key={c.id} type="button" data-id={c.id} disabled={disabled} className={c.id === courseId ? 'on' : ''} onClick={() => setCourseId(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <a id="collection-link" className="info-link" href={other.href.replace('?', 'play.html?')}>{other.label}</a>
        <h2>勝負するAI（ゴースト）</h2>
        <RunPicker
          id="ghost"
          disabled={disabled}
          runs={catalog?.runs ?? []}
          value={ghostId}
          none="なし（ひとりで走る）"
          label={(r) => r.unmeasured ? r.name : `${r.name}（合計 ${r.summary.total_time ?? '-'} 秒）`}
          onChange={(id) => {
            setGhostId(id)
            onGhostChanged()
          }}
        />
    </>
  )
}

/** コースの説明の行（幅・全長・自己ベスト）。読み込み中は、その旨 */
function courseSubtitle(course: Catalog['bench'][number] | null, best: number | null): string {
  const bestText = best != null ? ` ／ 自己ベスト ${best.toFixed(2)} 秒` : ''
  const sub = course
    ? `${course.label}（幅 ${course.width}＝約${Math.round(course.width * MM_PER_UNIT)}mm、全長 ${course.length}＝約${Math.round((course.length * MM_PER_UNIT) / 10)}cm）` +
      bestText
    : '読み込み中…'
  return sub
}

interface StageProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  ui: { time: string; banner: string }
  pads: [number, number]
  setPad: (idx: 0 | 1, v: number) => void
  label: string
  onStart: () => void
  startDisabled: boolean
  result: Line[]
  phase: Phase
  onInterrupt: () => void
}

/**
 * 走行の1画面: コース・時間・左右のパッド・開始／再走ボタン（#479）。
 * 結果はコース上のシートに大きく出し、その場で「もう一度」できる。
 * 走行中は開始ボタンを無効にし、中断はパッドから離れた時間の行の小さなボタンに分ける。
 */
/** スタートシグナル（#608）。カウントで赤いランプが順に点灯し、「GO!」で緑になる */
function StartSignalLights({ banner }: { banner: string }) {
  const signal = startSignal(banner)
  if (!signal) return null
  return (
    <div id="start-signal" className={`start-signal${signal.go ? ' go' : ''}`} role="status" aria-label={signal.label}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={`start-lamp${i < signal.lit ? ' lit' : ''}`} aria-hidden="true" />
      ))}
      <b aria-hidden="true">{signal.go ? 'GO!' : banner}</b>
    </div>
  )
}

export function PlayStage({ canvasRef, ui, pads, setPad, label, onStart, startDisabled, result, phase, onInterrupt }: StageProps) {
  const active = phase === 'count' || phase === 'run' || phase === 'spin'
  return (
    <div className="play-stage">
        <div className="play-course">
          <canvas id="cv" ref={canvasRef} />
          <StartSignalLights banner={ui.banner} />
          {result.length > 0 && (
            <div id="result" className="play-result" role="status">
              {result.map((line, i) => <div key={i}>{renderLine(line)}</div>)}
              <button id="again" type="button" onClick={onStart}>{AGAIN_LABEL}</button>
            </div>
          )}
        </div>
        <div className="stat">
          <span id="time">{ui.time}</span>
          <span id="state">{ui.banner}</span>
          {active && <button id="interrupt" type="button" className="play-interrupt" onClick={onInterrupt}>中断</button>}
        </div>
        <div className="pads">
          <Pad id="padL" label="左モーター" value={pads[0]} onChange={(v) => setPad(0, v)} />
          <Pad id="padR" label="右モーター" value={pads[1]} onChange={(v) => setPad(1, v)} />
        </div>
        <div className="ctl-row play-actions">
          <button id="go" type="button" onClick={onStart} disabled={startDisabled}>{label}</button>
        </div>
    </div>
  )
}

/** 走行中（カウント・走行・スピン）か。開始ボタンと選択欄を止める判定（#479） */
const isActivePhase = (phase: Phase) => phase === 'count' || phase === 'run' || phase === 'spin'

/** 開始ボタンの文字。走行中は押せないことが分かる文字にする（#479） */
function startLabel(phase: Phase): string {
  if (phase === 'done') return AGAIN_LABEL
  if (phase === 'count') return 'カウント中…'
  return isActivePhase(phase) ? '走行中…' : START_LABEL
}

interface ExtrasProps extends PickerProps {
  phase: Phase
  course: BenchCourse | null
}

/** 1画面の下: 開始前だけの説明と、コース・ゴーストの折りたたみ（#479） */
function PlayExtras({ phase, course, ...pickers }: ExtrasProps) {
  return (
    <>
        {phase === 'ready' && (
          <div className="info play-howto" id="play-howto">左右のパッドを、上に押すと前進、下に押すと後退します。中央と、離したときは止まります。両方を上に押して直進、片方だけ押して曲がります。</div>
        )}
        <details className="play-pickers" id="play-pickers">
          <summary>コース・ゴーストを選ぶ{course ? `（${course.label}）` : ''}</summary>
          <PlayPickers {...pickers} />
          <div className="info" style={{ marginTop: 8 }}>コースアウトすると、その場でスピンし、そのあと道路中央へ移動して再開します（合わせて2秒。タイムに加算）。回数の上限はありません（AIと同じ条件です）。</div>
          <RemotePlayDownload course={course} />
        </details>
    </>
  )
}

/** 自己ベスト（コースごと。localStorageに残す） */
function useBest(course: BenchCourse | null) {
  const [best, setBest] = useState<number | null>(null)
  const [bestFor, setBestFor] = useState<string | null>(null)
  if (course && bestFor !== course.id) {
    setBestFor(course.id)
    setBest(readBest(course.id))
  }
  const saveBest = useCallback((id: string, value: number) => {
    localStorage.setItem(bestKey(id), String(value))
    setBest(value)
  }, [])
  return { best, saveBest }
}

/** 左右のパッドの入力（中央の不感帯で吸着。キーボードは左 W/S、右 I/K） */
function usePads(inputRef: RefObject<[number, number]>) {
  const [pads, setPads] = useState<[number, number]>([0, 0])
  const setPad = useCallback((idx: 0 | 1, raw: number) => {
    const v = snapPadValue(raw)
    inputRef.current[idx] = v
    setPads((p) => (idx === 0 ? [v, p[1]] : [p[0], v]))
  }, [inputRef])
  useKeyPads(setPad)
  return { pads, setPads, setPad }
}

function PlayGame() {
  const { version, catalog, error } = useCatalog()
  const [pickedCourse, setCourseId] = useState('')
  const [pickedGhost, setGhostId] = useState<string | null>(null)
  // 選ぶまでは、先頭のコースと、人間と勝負しやすい「人間並み」のゴーストを使う
  const courseId = pickedCourse || catalog?.bench[0].id || ''
  const ghostId = pickedGhost ?? (catalog ? pickDefaultGhost(catalog.runs).id : '')
  const [ui, setUi] = useState({ time: '0.00 秒', banner: '' })
  const [result, setResult] = useState<Line[]>([])
  const [phase, setPhase] = useState<Phase>('ready')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<Game | null>(null)
  const inputRef = useRef<[number, number]>([0, 0])
  const reportedRef = useRef(false)
  const ghostRef = useGhost(catalog, courseId, ghostId, version)

  const course = useMemo(() => catalog?.bench.find((c) => c.id === courseId) ?? null, [catalog, courseId])
  const track = useMemo(() => (course ? prepareTrack(course) : null), [course])
  const edges = useMemo(() => (course ? makeEdges(course) : null), [course])
  const view = useMemo(() => (course ? makeView(course) : null), [course])
  const vehicle = catalog?.vehicle ?? DEFAULT_VEHICLE
  const { best, saveBest } = useBest(course)
  const { pads, setPads, setPad } = usePads(inputRef)

  const trackRef = useRef(track)
  const courseRef = useRef(course)
  useEffect(() => {
    trackRef.current = track
    courseRef.current = course
  }, [track, course])
  const begin = useCallback((make: typeof createGame) => {
    if (!trackRef.current) return
    const g = make(trackRef.current)
    gameRef.current = g
    reportedRef.current = false
    inputRef.current = [0, 0]
    setPads([0, 0])
    setResult([])
    setUi({ time: '0.00 秒', banner: '' })
    setPhase(g.phase)
  }, [setPads])
  const resetGame = useCallback(() => begin(createGame), [begin])
  const start = useCallback(() => begin(startGame), [begin])
  useDebugHook(useMemo(() => ({ setInput: (l: number, r: number) => { inputRef.current = [l, r] }, state: () => gameRef.current, course: () => courseRef.current, start, DT }), [start]))

  // コースを選んだら、最初から（自己ベストも、そのコースのものに戻す）
  useEffect(() => { if (course) resetGame() }, [course, resetGame])

  // スタートカウントの音（#608）。文字が変わるたびに、その秒の音を鳴らす
  useEffect(() => { playStartTone(ui.banner) }, [ui.banner])

  const onDone = useCallback((g: Game, id: string) => {
    const { lines, best: nb } = resultLines(g, ghostRef.current, readBest(id))
    if (nb != null) saveBest(id, nb)
    setResult(lines)
    setPhase('done')
  }, [ghostRef, saveBest])
  const onFrame = useCallback((g: Game) => {
    const time = timeText(g, ghostRef.current)
    setUi((u) => (u.time === time && u.banner === g.banner ? u : { time, banner: g.banner }))
    setPhase((p) => (p === g.phase ? p : g.phase))
  }, [ghostRef])
  useGameLoop({ track, edges, view, course, vehicle, gameRef, inputRef, ghostRef, canvasRef, reportedRef, onDone, onFrame })

  if (error) return <div id="msg">データを読み込めませんでした。</div>
  const active = isActivePhase(phase)
  return (
    <>
      <div className="play">
        <h2 style={{ marginTop: 12 }}>人が走る（AIと勝負）</h2>
        <div className="sub" id="sub">{courseSubtitle(course, best)}</div>
        <PlayStage
          canvasRef={canvasRef} ui={ui} pads={pads} setPad={setPad} label={startLabel(phase)} onStart={start}
          startDisabled={!track || active} result={result} phase={phase} onInterrupt={resetGame}
        />
        <PlayExtras
          phase={phase} course={course} catalog={catalog} version={version} courseId={courseId} setCourseId={setCourseId}
          ghostId={ghostId} setGhostId={setGhostId} disabled={active}
          onGhostChanged={() => { if (gameRef.current && gameRef.current.phase !== 'run') resetGame() }}
        />
      </div>
    </>
  )
}
