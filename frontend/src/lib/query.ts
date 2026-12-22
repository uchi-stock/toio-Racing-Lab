// 選択の状態は、アドレスに持つ（?v=v5&course=fuji&model=<結果ID>）。タイム表から開く・開き直すときに、同じ状態へ戻れる。
export const VERSIONS = ['v1', 'v2', 'v3', 'v4', 'v5'] as const
export type Version = (typeof VERSIONS)[number]
export const DEFAULT_VERSION: Version = 'v5'

export const MM_PER_UNIT = 1.38 // 1ユニットあたりのmm（公式プレイマットの座標から導いた値）

export const VERSION_INFO: Record<Version, string> = {
  v5: '',
  v4: '旧コース（v4）を表示中です。富士スピードウェイ・教習所の形が、v5とは違います（道幅は26）。印刷用PDFがあります。',
  v3: '旧コース（v3）を表示中です。ランダムに作った5本のコースです。印刷用PDFがあります。',
  v2: '旧コース（v2）を表示中です。公式プレイマット用の大きさで、toio本体は仮置きの大きさです。印刷用PDFはありません。',
  v1: '旧コース（v1）を表示中です。公式プレイマットには載らない大きさで、印刷用PDFはありません。',
}

export function parseVersion(value: string | null): Version {
  return (VERSIONS as readonly string[]).includes(value ?? '') ? (value as Version) : DEFAULT_VERSION
}

/** 実寸の版（mm表示・印刷あり） */
export const isRealScale = (v: Version) => v === 'v3' || v === 'v4' || v === 'v5'

/** 印刷用PDFの置き場所。v5は版ごとのフォルダ、v4・v3は直下 */
export const printDir = (v: Version) => (v === 'v5' ? 'print/v5/' : 'print/')

export function buildQuery(version: Version, course: string, model: string): string {
  return new URLSearchParams({ v: version, course, model }).toString()
}
