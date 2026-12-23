// 選択の状態は、アドレスに持つ（?v=v7&course=fuji&model=<結果ID>）。タイム表から開く・開き直すときに、同じ状態へ戻れる。
export const VERSIONS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'] as const
export type Version = (typeof VERSIONS)[number]
export const DEFAULT_VERSION: Version = 'v7'

export const MM_PER_UNIT = 1.38 // 1ユニットあたりのmm（公式プレイマットの座標から導いた値）

export const VERSION_INFO: Record<Version, string> = {
  v7: '',
  v6: '旧版（v6）を表示中です。v7と同じコースですが、車に旋回の限界が無い条件で計測しました（速いまま急カーブに入っても、曲がれます）。印刷用PDFがあります。',
  v5: '旧コース（v5）を表示中です。v6と同じ形で、A4に収まる大きさです（道幅は、オーバル約36mm・富士約22mm・教習所約19mm）。印刷用PDFがあります。',
  v4: '旧コース（v4）を表示中です。富士スピードウェイ・教習所の形が、v5・v6とは違います（道幅は26）。印刷用PDFがあります。',
  v3: '旧コース（v3）を表示中です。ランダムに作った5本のコースです。印刷用PDFがあります。',
  v2: '旧コース（v2）を表示中です。公式プレイマット用の大きさで、toio本体は仮置きの大きさです。印刷用PDFはありません。',
  v1: '旧コース（v1）を表示中です。公式プレイマットには載らない大きさで、印刷用PDFはありません。',
}

export function parseVersion(value: string | null): Version {
  return (VERSIONS as readonly string[]).includes(value ?? '') ? (value as Version) : DEFAULT_VERSION
}

/** 実寸の版（mm表示・印刷あり） */
export const isRealScale = (v: Version) => v === 'v3' || v === 'v4' || v === 'v5' || v === 'v6' || v === 'v7'

/** 用紙がA3だけの版（A4の印刷用PDFは無い。#256） */
export const isA3Only = (v: Version) => v === 'v6' || v === 'v7'

/** 印刷用PDFの置き場所。v5・v6は版ごとのフォルダ、v4・v3は直下。v7は、v6と同じコース（形・大きさ）なので、v6のPDFを使う（#184） */
export const printDir = (v: Version) => {
  if (v === 'v7') return 'print/v6/'
  return v === 'v5' || v === 'v6' ? `print/${v}/` : 'print/'
}

export function buildQuery(version: Version, course: string, model: string): string {
  return new URLSearchParams({ v: version, course, model }).toString()
}
