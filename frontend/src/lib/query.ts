// 選択の状態は、アドレスに持つ（?v=v8&course=fuji&model=<結果ID>）。タイム表から開く・開き直すときに、同じ状態へ戻れる。
// k1 は、コース集（国内のカートコース。#63）。固定コース（v1〜v8）と同じ仕組みで読む（results/benchmark_k1.json・index_k1.json）
export const VERSIONS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'k1'] as const
export type Version = (typeof VERSIONS)[number]
export const DEFAULT_VERSION: Version = 'v8'
export const COLLECTION_VERSION: Version = 'k1'
/** 1つ前の固定コース（教習所を含む3本）。未計測のモデルの、これまでの走りを見る先（#339） */
export const ARCHIVE_VERSION: Version = 'v7'
/** アーカイブの画面（?v=k1）に、コース集と並べて出す、以前の固定コース（#333・#452）。データは、ARCHIVE_VERSION のものを読む */
export const ARCHIVED_COURSES = ['oval', 'driving-school']

/** 走行履歴の過去コースの版の並び。現在の表はv8とコース集（k1）を統合した1つの表で、版のボタンは最下部に置く（#431・#439） */
export const ARCHIVE_VERSIONS: Version[] = ['v7', 'v6', 'v5', 'v4', 'v3', 'v2', 'v1']
export const isArchiveVersion = (v: Version): boolean => ARCHIVE_VERSIONS.includes(v)
/** コース集（k1）にだけあるコース。統合した表からプレビューを開くときは、k1のデータを読む（#431） */
const COLLECTION_ONLY_COURSES = ['suzuka-south', 'tsukuba-circuit'] // 鈴鹿南はメインのプレビューにも出す。どちらも走行データと印刷PDFはコース集（k1）のものを使う（#452・#527）
export const courseVersion = (version: Version, courseId: string): Version =>
  version === DEFAULT_VERSION && COLLECTION_ONLY_COURSES.includes(courseId) ? COLLECTION_VERSION : version

/** 固定コースとアーカイブ（コース集の画面。#333）の、行き来のリンク（プレビュー・手動運転に出す）。v7からも、固定コースに戻る */
export function collectionSwitch(version: Version): { href: string; label: string } {
  return version === COLLECTION_VERSION || version === ARCHIVE_VERSION
    ? { href: `?v=${DEFAULT_VERSION}`, label: '← 固定コースに戻る' }
    : { href: `?v=${COLLECTION_VERSION}`, label: 'アーカイブ（オーバル・教習所）を見る →' }
}

/** アーカイブの画面で、以前の固定コース（オーバル・教習所）を選んでいるか */
const isArchivedCourse = (version: Version, courseId: string) => version === COLLECTION_VERSION && ARCHIVED_COURSES.includes(courseId)

/** 走行のデータ・コースの情報を読む版。アーカイブのオーバル・教習所はv7、メインの鈴鹿南コースはk1のデータを読む（#333・#452） */
export const sourceVersion = (version: Version, courseId: string): Version => (isArchivedCourse(version, courseId) ? ARCHIVE_VERSION : courseVersion(version, courseId))

export const MM_PER_UNIT = 1.38 // 1ユニットあたりのmm（公式プレイマットの座標から導いた値）

export const VERSION_INFO: Record<Version, string> = {
  v8: '',
  v7: 'アーカイブ（v7）を表示中です。オーバル・富士スピードウェイ・教習所の3コースです。富士は、今のコース（v8）と同じです。オーバルは、アーカイブへ移しました。印刷用PDFがあります。',
  k1: '国内のカートコースを、A3に収まる形にしたものです。実際の全長・幅員は、コースの情報に出ます。道幅は、実際より広くなっています。印刷用PDFがあります。',
  v6: '旧版（v6）を表示中です。v7と同じコースですが、車に旋回の限界が無い条件で計測しました（速いまま急カーブに入っても、曲がれます）。印刷用PDFがあります。',
  v5: '旧コース（v5）を表示中です。v6と同じ形で、A4に収まる大きさです（道幅は、オーバル約36mm・富士約22mm・教習所約19mm）。印刷用PDFがあります。',
  v4: '旧コース（v4）を表示中です。富士スピードウェイ・教習所の形が、v5・v6とは違います（道幅は26）。印刷用PDFがあります。',
  v3: '旧コース（v3）を表示中です。ランダムに作った5本のコースです。印刷用PDFがあります。',
  v2: '旧コース（v2）を表示中です。公式プレイマット用の大きさで、toio本体は仮置きの大きさです。印刷用PDFはありません。',
  v1: '旧コース（v1）を表示中です。公式プレイマットには載らない大きさで、印刷用PDFはありません。',
}

/** プレビューに出す、選んだコースの版の説明 */
const ARCHIVED_COURSE_NAMES: Record<string, string> = { oval: 'オーバル', 'driving-school': '教習所' }
export const courseInfo = (version: Version, courseId: string): string =>
  isArchivedCourse(version, courseId) ? `${ARCHIVED_COURSE_NAMES[courseId]}は、以前の標準のコース（v7）です。印刷用PDFがあります。` : VERSION_INFO[version]

export function parseVersion(value: string | null): Version {
  return (VERSIONS as readonly string[]).includes(value ?? '') ? (value as Version) : DEFAULT_VERSION
}

/** 実寸の版（mm表示・印刷あり） */
export const isRealScale = (v: Version) => v === 'k1' || v === 'v3' || v === 'v4' || v === 'v5' || v === 'v6' || v === 'v7' || v === 'v8'

/** 用紙がA3だけの版（A4の印刷用PDFは無い。#256） */
export const isA3Only = (v: Version) => v === 'v6' || v === 'v7' || v === 'v8' || v === 'k1'

/** 印刷用PDFの置き場所。v5・v6・v8は版ごとのフォルダ、v4・v3は直下。v7は、v6と同じコース（形・大きさ）なので、v6のPDFを使う（#184） */
export const printDir = (v: Version) => {
  if (v === 'v7') return 'print/v6/'
  if (v === 'k1') return 'print/collection/' // コース集のA3用PDF（#63）
  return v === 'v5' || v === 'v6' || v === 'v8' ? `print/${v}/` : 'print/'
}

export function buildQuery(version: Version, course: string, model: string): string {
  return new URLSearchParams({ v: version, course, model }).toString()
}
