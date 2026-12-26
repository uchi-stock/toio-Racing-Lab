import { useRef, useState } from 'react'
import Modal from './Modal'
import { RESULTS_VERSION_INFO } from './lib/results'
import type { Version } from './lib/query'

/** 見かた。説明は、画面の上に常には出さず、❓から開く（#225） */
const HOW_TO = [
  '易=易しい 標=標準 難=難しい。',
  '数字（タイム）をタップすると、そのコースとモデルのプレビューを開きます。',
  'タイムは、同じコースの中だけで比べます。現在の表は、v8とコース集を統合した表です。過去コースは、最下部の版のボタンで切り替えます。',
  '見出し（モデル・各コース・合計・日時）をタップすると、その列で並べ替えます。もう一度タップすると、向きが逆になります。日時は、最新順から始まります。',
  '表には、並べ替えた上位10件がまず出ます（並べ替えは、全件から行います）。「もっと見る」で、10件ずつ追加できます。モデル名の前の数字が、今の並びでの順位です。',
  '名前をタップすると、詳細（成績・検証・学習のパラメータ）が開きます。',
  'ログインすると、自分で学習した結果（同じ版のもの）も、「自分の学習」として、表に並びます。',
  '詳細の「基準との差」は、同じ操作方式の基準（Pure Pursuit）と比べた差です。未完走のときや、条件が違うときは、比べません（—）。',
]

/** ❓のボタンと、説明のモーダル。説明は、今見ている版のもの。閉じたら、❓へフォーカスを戻す。 */
export function ResultsHelp({ version }: { version: Version }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        type="button" id="help" className="help-btn" ref={button}
        aria-label="走行履歴の説明を開く" aria-haspopup="dialog" onClick={() => setOpen(true)}
      >❓</button>
      {open && (
        <Modal title="走行履歴の見かた" onClose={() => setOpen(false)} returnFocus={button}>
          <div id="help-body">
            <h3>見かた</h3>
            <ul>{HOW_TO.map((t) => <li key={t}>{t}</li>)}</ul>
            <h3 id="help-version">{version === 'v8' ? '現在のコース（v8とコース集）' : `この版（${version}）のコース`}</h3>
            <p className="verinfo-text">{RESULTS_VERSION_INFO[version]}</p>
          </div>
        </Modal>
      )}
    </>
  )
}
