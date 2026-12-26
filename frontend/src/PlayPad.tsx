import { useRef } from 'react'

const clamp = (v: number) => Math.max(-1, Math.min(1, v))

/** パッド中央の不感帯。中央付近は停止（0）に吸着させ、意図しない微速走行を防ぐ（#479）。 */
export const PAD_DEAD_ZONE = 0.08
export function snapPadValue(v: number): number {
  return Math.abs(v) < PAD_DEAD_ZONE ? 0 : clamp(v)
}

/** 左右のモーターのパッド。上に押すと前進、下に押すと後退、中央で停止。離すと止まる。 */
export function Pad({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (v: number) => void }) {
  const dragging = useRef(false)
  const fromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return snapPadValue(-((e.clientY - r.top) / r.height - 0.5) / 0.38)
  }
  const release = () => {
    dragging.current = false
    onChange(0)
  }
  return (
    <div
      className="pad"
      id={id}
      role="slider"
      aria-label={`${label}（上に押すと前進、下に押すと後退、中央で停止）`}
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={Math.round(value * 100) / 100}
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
      <span className="pad-label">{label}</span>
      <span className="pad-forward">▲ 前進</span>
      <span className="pad-stop">停止</span>
      <span className="pad-back">▼ 後退</span>
      <div className="dead-zone" />
      <div className="mid" />
      <div className="knob" style={{ top: `${50 - value * 38}%` }} />
    </div>
  )
}

