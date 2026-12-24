import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Modal from './Modal'

interface Props {
  /** 何の解説か（読み上げの名前になる。「◯◯の解説を開く」） */
  label: string
  /** モーダルの見出し。無ければ、label と同じ */
  title?: string
  children: ReactNode
}

/**
 * ℹ️のボタンと、解説のモーダル（#334）。押すと開き、閉じたら、ℹ️へフォーカスを戻す。
 * モーダルは、body の直下に出す。置いた場所のスタイル（.chips button など）が、モーダルの中のボタンに効かないようにするため。
 */
export default function InfoButton({ label, title = label, children }: Props) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        type="button" className="help-btn" ref={button}
        aria-label={`${label}の解説を開く`} aria-haspopup="dialog" onClick={() => setOpen(true)}
      >ℹ️</button>
      {open && createPortal(<Modal title={title} onClose={() => setOpen(false)} returnFocus={button}>{children}</Modal>, document.body)}
    </>
  )
}
