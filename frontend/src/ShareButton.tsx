import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Modal from './Modal'
import QrCode from './QrCode'
import { copyPageUrl, shareUrl } from './lib/share'

/** アドレスの欄・コピー・QRコード。開くたびに作り直すので、コピーの結果は、残らない。 */
function SharePanel({ url }: { url: string }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle')
  const field = useRef<HTMLInputElement>(null)
  // iOS Safari は、select() だけでは、選んだ範囲が出ないことがある
  const selectAll = () => field.current?.setSelectionRange(0, url.length)
  const copy = async () => {
    const ok = await copyPageUrl(url)
    setCopied(ok ? 'done' : 'failed')
    if (!ok) {
      field.current?.focus()
      selectAll()
    }
  }
  return (
    <div className="share">
      <input
        type="text" id="share-url" className="share-url" readOnly value={url} ref={field}
        aria-label="このページのアドレス" onFocus={selectAll}
      />
      <button type="button" id="share-copy" className="share-copy" onClick={() => { void copy() }}>コピー</button>
      <div className="info" id="share-result" role="status">
        {copied === 'done' && 'コピーしました'}
        {copied === 'failed' && 'コピーできませんでした。アドレスの欄を長押しして、コピーしてください。'}
      </div>
      <QrCode value={url} />
    </div>
  )
}

/** 見出しの行の「共有」のボタンと、モーダル（#681）。アドレスは、押したときのものを出す。 */
export default function ShareButton() {
  const [url, setUrl] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        type="button" id="share-button" className="share-button" ref={button}
        aria-label="このページを共有" aria-haspopup="dialog" onClick={() => setUrl(shareUrl())}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" />
        </svg>
      </button>
      {url !== null && createPortal(
        <Modal title="このページを共有" onClose={() => setUrl(null)} returnFocus={button}><SharePanel url={url} /></Modal>,
        document.body,
      )}
    </>
  )
}
