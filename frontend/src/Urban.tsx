import { useEffect, useRef, useState } from 'react'
import Shell from './Shell'
import { getJson } from './lib/data'
import CrossRoad from './CrossRoad'
import { LIGHT_LABELS, MARGIN_X, URBAN_URL, VIEW_HEIGHT, lightAt, paintUrban, statusAt, type UrbanData } from './lib/urban'

// 公道モードの画面（#172 第1弾）。信号機が1つの一本道を、赤で止まり、青で進んで、目的地まで走る様子を、再生して見る。
// 再生するのは、Pythonが書き出したデータ（app/results/urban_u1.json）。ログイン不要。レースの成績の表には、入らない。
const RATES = [0.5, 1, 2, 4]

const playLabelOf = (playing: boolean, atEnd: boolean) => {
  if (playing) return '⏸ 一時停止'
  return atEnd ? '↻ もう一度' : '▶ 再生'
}

const sec = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} 秒`)

function Player({ data }: { data: UrbanData }) {
  const frames = data.run.frames
  const max = frames.length - 1
  const dt = data.run.dt
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [rate, setRate] = useState(1)
  const frameRef = useRef(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let raf = 0
    const step = (now: number) => {
      const next = Math.min(max, frameRef.current + (Math.max(0, now - last) / 1000) * rate / dt)
      last = now
      frameRef.current = next
      setFrame(next)
      if (next >= max) setPlaying(false)
      else raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, rate, max, dt])

  const fi = Math.min(Math.floor(frame), max)
  useEffect(() => {
    const cv = canvasRef.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    const dpr = window.devicePixelRatio || 1
    cv.width = Math.round(cv.clientWidth * dpr)
    cv.height = Math.round((cv.width * VIEW_HEIGHT) / (data.road.length + MARGIN_X * 2))
    paintUrban(ctx, data, fi, cv.width, cv.height)
  }, [data, fi])

  const seek = (f: number) => { frameRef.current = f; setFrame(f) }
  const atEnd = frame >= max
  const light = lightAt(data, fi)
  const playLabel = playLabelOf(playing, atEnd)
  const onPlay = () => {
    if (!playing && atEnd) seek(0)
    setPlaying(!playing)
  }
  return (
    <>
      <canvas id="urban-cv" ref={canvasRef} style={{ aspectRatio: `${data.road.length + MARGIN_X * 2} / ${VIEW_HEIGHT}` }} aria-label="公道モードの再生" />
      <input type="range" id="urban-seek" min={0} max={max} value={fi} aria-label="再生位置" onChange={(e) => { setPlaying(false); seek(Number(e.target.value)) }} />
      <div className="stat">
        <span id="urban-clock">{`${(fi * dt).toFixed(1)} / ${(max * dt).toFixed(1)} 秒`}</span>
        <span id="urban-light">{`信号: ${LIGHT_LABELS[light]}`}</span>
      </div>
      <p id="urban-status" className="mt-2 mb-0">{statusAt(data, fi)}</p>
      <div className="ctl-row">
        <button id="urban-play" onClick={onPlay}>{playLabel}</button>
        {RATES.map((r) => (
          <button key={r} data-rate={r} className={r === rate ? 'on' : ''} onClick={() => setRate(r)}>{r}x</button>
        ))}
      </div>
    </>
  )
}

export default function Urban() {
  const [data, setData] = useState<UrbanData | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let alive = true
    getJson<UrbanData>(URBAN_URL).then((d) => { if (alive) setData(d) }).catch((e) => { console.error(e); if (alive) setError(true) })
    return () => { alive = false }
  }, [])

  const s = data?.summary
  return (
    <Shell active="urban">
      <h2 className="h5 mt-3">公道モード（信号機が1つの一本道）</h2>
      <p className="small">赤で止まり、青で進んで、目的地まで走ります。赤で待った分だけ、タイムが長くなります。レースの成績の表には、入りません。</p>
      {error && <p id="urban-error" role="alert">データを読み込めませんでした。しばらくしてから、開き直してください。</p>}
      {!data && !error && <p id="urban-loading">読み込み中…</p>}
      {data && s && (
        <>
          <Player data={data} />
          <h3 className="h6 mt-4">結果</h3>
          <div id="urban-summary">
            <div className="stat"><span>目的地までのタイム</span><span id="urban-time">{sec(s.time)}</span></div>
            <div className="stat"><span>信号が無い道のタイム</span><span id="urban-free">{sec(s.free_time)}</span></div>
            <div className="stat"><span>信号による遅れ</span><span id="urban-delay">{s.delay === null ? '—' : `+${s.delay.toFixed(1)} 秒`}</span></div>
            <div className="stat"><span>止まって待った時間</span><span id="urban-wait">{sec(s.wait)}</span></div>
            <div className="stat"><span>信号無視</span><span id="urban-violations">{`${s.violations} 回`}</span></div>
            <div className="stat"><span>道からはみ出し</span><span id="urban-offroad">{`${s.off_road} 回`}</span></div>
          </div>
          <p id="urban-verdict" className="fw-bold mt-3">{s.completed ? '完走（違反なし）' : '違反があります'}</p>
        </>
      )}
      <CrossRoad />
    </Shell>
  )
}
