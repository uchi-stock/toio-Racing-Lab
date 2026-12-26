import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * 走行の盤面（キャンバス）を上部に固定する枠（#487）。
 * スクロールして盤面が上部に張り付いたら is-stuck を付け、CSSでキャンバスを縮小する。
 * コース・モデル選択はこの枠の外（下）に置くため、走行を見ながら切り替えられる。
 */
export default function StageFrame({ children }: { children: ReactNode }) {
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)

  // 切替で枠が作り直されても、スクロール位置から張り付き状態をすぐ判定する（縮小前の大きさで一瞬出さない）
  useLayoutEffect(() => {
    const el = sentinelRef.current
    if (el && el.getBoundingClientRect().top < 0) setStuck(true)
  }, [])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 12),
      { rootMargin: '-12px 0px 0px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <>
      <div ref={sentinelRef} className="preview-sentinel" aria-hidden="true" />
      <div className={`preview-sticky${stuck ? ' is-stuck' : ''}`}>{children}</div>
    </>
  )
}
