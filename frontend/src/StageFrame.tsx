import type { ReactNode } from 'react'

/**
 * 走行の盤面（キャンバス）を上部に固定する枠（#487）。
 * スクロールしても盤面の大きさは変えない（#528）。張り付いたら縮小する形は、
 * 固定枠の高さが変わって下の内容が跳ね、コースの絵が拡大縮小して見えるためやめた。
 * コース・モデル選択はこの枠の外（下）に置くため、走行を見ながら切り替えられる。
 */
export default function StageFrame({ children }: { children: ReactNode }) {
  return <div className="preview-sticky">{children}</div>
}
