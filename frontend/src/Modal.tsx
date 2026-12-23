import { useEffect, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'

interface Props {
  title: string
  onClose: () => void
  /** 閉じたあと、フォーカスを戻す先。iOS Safari は、タップしたボタンにフォーカスが乗らないため、開くボタンを、ここで教える */
  returnFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/**
 * 共通のモーダル（下から出るシート）。走行結果の詳細（#227）・説明（#225）などで使う。
 * 閉じ方: 外側のタップ・「閉じる」ボタン・Escキー。開いている間は、後ろの画面をスクロールさせず（位置を保つ）、
 * Tabキーの移動をモーダルの中に閉じ込める。閉じたら、開く前にフォーカスのあった要素へ戻す。
 */
export default function Modal({ title, onClose, returnFocus, children }: Props) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const returnRef = useRef(returnFocus)
  useEffect(() => {
    onCloseRef.current = onClose
    returnRef.current = returnFocus
  })

  // Escキーの受付とフォーカスの移動は、useLayoutEffect で行う。useEffect だと、モーダルが画面に出てから、
  // 受付が登録されるまでに、すき間ができる。その間に押されたEscは、取りこぼされる（#270。負荷の高い環境で、まれに起きた）
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel.current) return
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0], last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === panel.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      const target = returnRef.current?.current ?? opener
      if (target && document.contains(target)) target.focus()
    }
  }, [])

  return (
    <div className="sheet-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={panel}>
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="sheet-close" aria-label="閉じる" onClick={onClose}>✕</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
