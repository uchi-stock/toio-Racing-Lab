// 日時は、日本時間（JST）に固定して表示する。端末のタイムゾーンの設定には、依らない。
const TZ = 'Asia/Tokyo'

export function formatJst(iso: string, withSeconds = true): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const text = d.toLocaleString('sv-SE', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
  })
  return `${text} (JST)`
}

/** 表の列に収まる短い日時（月-日 時:分、日本時間）。例: 12-22 10:35（#341） */
export function formatJstShort(iso: string): string {
  if (!iso) return '—' // 日時が空のときは、空の表示（#374）
  const text = formatJst(iso, false)
  return text === iso ? iso : text.slice(5, 16)
}
