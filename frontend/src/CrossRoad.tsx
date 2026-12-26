import { useEffect, useRef, useState } from 'react'
import { getJson } from './lib/data'
import { CROSS_URL, crossLight, crossStatus, paintCross, type CrossData } from './lib/crossroad'
import { LIGHT_LABELS } from './lib/urban'

// 公道モード 第2弾（#172）の画面。十字路で、目的地（直進・左・右）を選ぶと、最短ルートを走る様子を、再生して見る。
const playLabelOf = (playing: boolean, atEnd: boolean) => {
  if (playing) return '⏸ 一時停止'
  return atEnd ? '↻ もう一度' : '▶ 再生'
}
const sec = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} 秒`)

function Player({ data, goal }: { data: CrossData; goal: string }) {
  const run = data.runs[goal]
  const max = run.frames.length - 1
  const [frame, setFrame] = useState(0)
  // 初期状態は一時停止（#489）。一本道と同時に自動再生すると、画面外で終わってしまうため。
  // 目的地を切り替えたとき（keyで作り直し）も、止まった状態から「再生」で始める。
  const [playing, setPlaying] = useState(false)
  const frameRef = useRef(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let raf = 0
    const step = (now: number) => {
      const next = Math.min(max, frameRef.current + (Math.max(0, now - last) / 1000) / run.dt)
      last = now
      frameRef.current = next
      setFrame(next)
      if (next >= max) setPlaying(false)
      else raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, max, run.dt])

  const fi = Math.min(Math.floor(frame), max)
  useEffect(() => {
    const cv = canvasRef.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    cv.width = cv.height = Math.round(cv.clientWidth * (window.devicePixelRatio || 1))
    paintCross(ctx, data, run, fi, cv.width)
  }, [data, run, fi])

  const seek = (f: number) => { frameRef.current = f; setFrame(f) }
  const atEnd = frame >= max
  const playLabel = playLabelOf(playing, atEnd)
  const onPlay = () => {
    if (!playing && atEnd) seek(0)
    setPlaying(!playing)
  }
  return (
    <>
      <canvas id="cross-cv" ref={canvasRef} style={{ aspectRatio: '1 / 1', maxWidth: 420 }} aria-label="十字路の再生" />
      <input type="range" id="cross-seek" min={0} max={max} value={fi} aria-label="十字路の再生位置" onChange={(e) => { setPlaying(false); seek(Number(e.target.value)) }} />
      <div className="stat">
        <span id="cross-clock">{`${(fi * run.dt).toFixed(1)} / ${(max * run.dt).toFixed(1)} 秒`}</span>
        <span id="cross-light-ew">{`東西の信号: ${LIGHT_LABELS[crossLight(run, fi, 'ew')]}`}</span>
        <span id="cross-light-ns">{`南北の信号: ${LIGHT_LABELS[crossLight(run, fi, 'ns')]}`}</span>
      </div>
      <p id="cross-status" className="mt-2 mb-0">{crossStatus(data, run, fi)}</p>
      <div className="ctl-row">
        <button id="cross-play" className="play-primary" onClick={onPlay}>{playLabel}</button>
      </div>
    </>
  )
}

export default function CrossRoad() {
  const [data, setData] = useState<CrossData | null>(null)
  const [error, setError] = useState(false)
  const [goal, setGoal] = useState('E')
  useEffect(() => {
    let alive = true
    getJson<CrossData>(CROSS_URL).then((d) => { if (alive) setData(d) }).catch((e) => { console.error(e); if (alive) setError(true) })
    return () => { alive = false }
  }, [])
  const run = data?.runs[goal]
  return (
    <section id="cross">
      <h2 className="h5 mt-4">公道モード（十字路と、進路の選択）</h2>
      <p className="small">西からスタートして、目的地（直進・左・右）へ、最短距離のルートで走ります。東西が青のとき、南北は赤です。</p>
      {error && <p id="cross-error" role="alert">十字路のデータを読み込めませんでした。しばらくしてから、開き直してください。</p>}
      {!data && !error && <p id="cross-loading">読み込み中…</p>}
      {data && run && (
        <>
          <div className="ctl-row" role="group" aria-label="目的地">
            {Object.entries(data.goals).map(([g, label]) => (
              <button key={g} data-goal={g} className={g === goal ? 'on' : ''} aria-pressed={g === goal} onClick={() => setGoal(g)}>{label}</button>
            ))}
          </div>
          <Player key={goal} data={data} goal={goal} />
          <h3 className="h6 mt-4">結果</h3>
          <div id="cross-summary">
            <div className="stat"><span>ルート</span><span id="cross-route">{run.route.join(' → ')}（{run.route_length.toFixed(0)}）</span></div>
            <div className="stat"><span>目的地までのタイム</span><span id="cross-time">{sec(run.time)}</span></div>
            <div className="stat"><span>止まって待った時間</span><span id="cross-wait">{sec(run.wait)}</span></div>
            <div className="stat"><span>信号無視</span><span id="cross-violations">{`${run.violations} 回`}</span></div>
            <div className="stat"><span>道からはみ出し</span><span id="cross-offroad">{`${run.off_road} 回`}</span></div>
          </div>
          <p id="cross-verdict" className="fw-bold mt-3">{run.completed ? '完走（違反なし）' : '違反があります'}</p>
        </>
      )}
    </section>
  )
}
