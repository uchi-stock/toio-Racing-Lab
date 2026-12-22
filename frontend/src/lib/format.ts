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
