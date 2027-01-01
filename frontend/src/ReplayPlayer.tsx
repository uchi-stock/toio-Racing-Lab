import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { ASPECT, makeEdges, makeView, paintCar, paintCourse, paintTrail } from './lib/course'
import { MM_PER_UNIT } from './lib/query'
import type { Course, Lap } from './lib/types'
import StageFrame from './StageFrame'

const RATES = [0.5, 1, 2, 4]

/** ループ再生（#679）で、ゴールの位置に止めておく時間（ミリ秒）。再生ループの時刻で数える */
export const LOOP_PAUSE_MS = 1000

/**
 * 走行の再生（キャンバス・再生位置・速さ・再生ボタン）。トップページ（プレビュー）と、学習画面（シミュレーター）で共用する。
 * ``lap`` か ``course`` が変わったら、頭から再生し直す。
 * ``overlayPlay``（プレビュー。#487）では、キャンバスを上部に固定する。
 * ``loop``（プレビュー。#679）では、最後のコマで約1秒止めてから、頭へ戻して、繰り返す。既定は、最後で止まる。
 * 再生／一時停止はコースに重ねず、再生スピード調整ボタンの並びの左端に置く（#526・#554）。
 * 再生位置・速さは固定の外に置き、スクロールで流れる。
 */
const playLabelOf = (playing: boolean, atEnd: boolean) => {
  if (playing) return '⏸ 一時停止'
  return atEnd ? '↻ もう一度' : '▶ 再生'
}

/** 画面の大きさが変わるたびに増える数（描き直しのきっかけ） */
function useResizeTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const onResize = () => setTick((n) => n + 1)
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])
  return tick
}

interface DrawArgs {
  canvasRef: RefObject<HTMLCanvasElement | null>
  course: Course
  edges: ReturnType<typeof makeEdges>
  view: ReturnType<typeof makeView>
  frames: Lap['frames']
  frame: number
  body: number
  max: number
  resized: number
}

/** 今のフレームをキャンバスへ描く */
function useDrawFrame({ canvasRef, course, edges, view, frames, frame, body, max, resized }: DrawArgs) {
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    cv.width = Math.round(cv.clientWidth * dpr)
    cv.height = Math.round(cv.width / ASPECT)
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const fi = Math.min(Math.floor(frame), max)
    paintCourse(ctx, course, edges, view, cv.width, cv.height)
    paintTrail(ctx, view, cv.width, cv.height, frames, fi)
    paintCar(ctx, view, cv.width, cv.height, frames[fi][0], frames[fi][1], frames[fi][2], body)
  }, [canvasRef, course, edges, view, frames, frame, body, max, resized])
}

interface PlayToggleArgs {
  playing: boolean
  atEnd: boolean
  moveTo: (f: number) => void
  setPlaying: Dispatch<SetStateAction<boolean>>
}

/**
 * 再生／一時停止の切り替え（#494）。終わりまで再生したあとは、頭から。
 * キャンバスタップのときは、中央にアイコンを一瞬だけ出す（flash）。
 */
function usePlayToggle({ playing, atEnd, moveTo, setPlaying }: PlayToggleArgs) {
  // nは、同じアイコンでも表示し直すための通し番号
  const [flash, setFlash] = useState<{ icon: string; n: number } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current) }, [])
  const togglePlay = (showFlash: boolean) => {
    if (!playing && atEnd) moveTo(0)
    const next = !playing
    setPlaying(next)
    if (showFlash) {
      if (flashTimer.current) clearTimeout(flashTimer.current)
      setFlash((f) => ({ icon: next ? '▶' : '⏸', n: (f?.n ?? 0) + 1 }))
      flashTimer.current = setTimeout(() => setFlash(null), 650)
    }
  }
  return { flash, togglePlay }
}

interface SeekArgs {
  fi: number
  max: number
  playing: boolean
  frameRef: RefObject<number>
  moveTo: (f: number) => void
  setPlaying: Dispatch<SetStateAction<boolean>>
}

/**
 * シークバー（#494）。スクラブ中は止めて位置を正確に合わせ、
 * 再生中に始めたスクラブは、指を離したら元の再生状態へ戻す（終わりまで送ったときは、止めたまま）。
 */
function SeekBar({ fi, max, playing, frameRef, moveTo, setPlaying }: SeekArgs) {
  const scrubWasPlaying = useRef(false)
  const endScrub = () => {
    if (scrubWasPlaying.current && frameRef.current < max) setPlaying(true)
    scrubWasPlaying.current = false
  }
  return (
    <input
      type="range" id="seek" min={0} max={max} value={fi} aria-label="再生位置"
      onPointerDown={() => {
        scrubWasPlaying.current = playing
        if (playing) setPlaying(false)
      }}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
      onChange={(e) => moveTo(Number(e.target.value))}
    />
  )
}

interface LoopArgs {
  playing: boolean
  rate: number
  max: number
  dt: number
  loop: boolean
  frameRef: RefObject<number>
  moveTo: (f: number) => void
  setPlaying: Dispatch<SetStateAction<boolean>>
}

/**
 * 再生（requestAnimationFrame）。最後のコマに着いたら、止める。
 * ``loop``（#679）のときは、止めずに、約1秒（LOOP_PAUSE_MS）ゴールの位置にとどめてから、0コマ目へ戻して続ける。
 * とどめる時間は、rAFの時刻で数える（setTimeoutを使わないので、後始末の漏れが無い）。
 */
function useReplayLoop({ playing, rate, max, dt, loop, frameRef, moveTo, setPlaying }: LoopArgs) {
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let raf = 0
    let holdStart: number | null = null // ループ再生で、ゴールの位置に止めはじめた時刻
    const step = (now: number) => {
      if (holdStart !== null) {
        if (now - holdStart >= LOOP_PAUSE_MS) { // 約1秒止めたら、スタートへ戻して、続ける
          holdStart = null
          last = now
          moveTo(0)
        }
        raf = requestAnimationFrame(step)
        return
      }
      // rAFの時刻は、記録した時刻より少し前になることがあるため、0以上に丸める
      const next = Math.min(max, frameRef.current + (Math.max(0, now - last) / 1000) * rate / dt)
      last = now
      moveTo(next)
      if (next < max) raf = requestAnimationFrame(step)
      else if (loop) { holdStart = now; raf = requestAnimationFrame(step) }
      else setPlaying(false)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, rate, max, dt, loop, frameRef, moveTo, setPlaying])
}

export default function ReplayPlayer({ course, lap, dt, body, real = true, overlayPlay = false, loop = false }: { course: Course; lap: Lap; dt: number; body: number; real?: boolean; overlayPlay?: boolean; loop?: boolean }) {
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const resized = useResizeTick()
  const frameRef = useRef(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const edges = useMemo(() => makeEdges(course), [course])
  const view = useMemo(() => makeView(course), [course])
  const frames = lap.frames
  const max = frames.length - 1

  const moveTo = useCallback((f: number) => { frameRef.current = f; setFrame(f) }, [])

  // 走行（コース・走り）が変わったら、頭から再生する。effectで状態を戻さず、描画中に、前の値と比べて調整する（Reactの推奨の形）
  const [shown, setShown] = useState<{ lap: Lap; course: Course } | null>(null)
  if (shown?.lap !== lap || shown?.course !== course) {
    setShown({ lap, course })
    setFrame(0)
    setPlaying(true)
  }
  useEffect(() => {
    frameRef.current = 0 // 再生ループが動く前（rAFより前）に、位置の記録も、頭に戻す
  }, [shown])

  useReplayLoop({ playing, rate, max, dt, loop, frameRef, moveTo, setPlaying })

  useDrawFrame({ canvasRef, course, edges, view, frames, frame, body, max, resized })

  const fi = Math.min(Math.floor(frame), max)
  const speed = fi ? Math.hypot(frames[fi][0] - frames[fi - 1][0], frames[fi][1] - frames[fi - 1][1]) / dt : 0
  const atEnd = frame >= max
  const playLabel = playLabelOf(playing, atEnd)
  const { flash, togglePlay } = usePlayToggle({ playing, atEnd, moveTo, setPlaying })
  const playButton = (
    <button id="play" onClick={() => togglePlay(false)}>{playLabel}</button>
  )
  const canvas = (
    <canvas
      id="cv" ref={canvasRef} role="button" tabIndex={0} aria-pressed={playing} aria-label="走行表示を切り替え"
      onClick={() => togglePlay(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePlay(true) }
      }}
    />
  )


  return (
    <>
      {overlayPlay
        ? <StageFrame><div className="preview-stage stage">{canvas}{flash && <span key={flash.n} className="stage-flash" aria-hidden="true"><i>{flash.icon}</i></span>}</div></StageFrame>
        : <div className="stage">{canvas}{flash && <span key={flash.n} className="stage-flash" aria-hidden="true"><i>{flash.icon}</i></span>}</div>}
      <SeekBar fi={fi} max={max} playing={playing} frameRef={frameRef} moveTo={moveTo} setPlaying={setPlaying} />
      <div className="stat">
        <span id="time">{`${(fi * dt).toFixed(1)} / ${(max * dt).toFixed(1)} 秒`}</span>
        <span id="speed">{real ? `速度 ${(speed * MM_PER_UNIT).toFixed(0)} mm/秒（最高 350）` : `速度 ${speed.toFixed(0)}`}</span>
      </div>
      <div className="ctl-row">
        {playButton}
        {RATES.map((r) => (
          <button key={r} data-rate={r} className={r === rate ? 'on' : ''} onClick={() => setRate(r)}>{r}x</button>
        ))}
      </div>
    </>
  )
}
