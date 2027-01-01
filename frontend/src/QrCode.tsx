import { QRCodeSVG } from 'qrcode.react'

/**
 * QRコード（#681）。画面の中で、SVGで描く。アドレスを、外部のサービスへ送らない。
 * ライブラリは、dev-standards の共有部品（shared/ui/QrCard.jsx）と同じ qrcode.react。
 * 暗い画面でも読み取れるように、白い地に黒で描き、周りの余白（4マス）を付ける。
 */
export default function QrCode({ value }: { value: string }) {
  return (
    <div className="share-qr">
      <QRCodeSVG value={value} size={220} level="M" marginSize={4} title="このページのQRコード" />
    </div>
  )
}
