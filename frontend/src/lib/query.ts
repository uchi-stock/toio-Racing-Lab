// 選択の状態は、アドレスに持つ（?v=v9&course=fuji&model=<結果ID>）。タイム表から開く・開き直すときに、同じ状態へ戻れる。
// k2 は、コース集（国内のカートコース。#63）。k1と同じコースで、走行制約（#563）のある車両で測り直した版。固定コース（v1〜v9）と同じ仕組みで読む
export const VERSIONS = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'k1', 'k2'] as const
export type Version = (typeof VERSIONS)[number]
export const DEFAULT_VERSION: Version = 'v9'
export const COLLECTION_VERSION: Version = 'k2'
/** 1つ前の固定コース（教習所を含む3本）。未計測のモデルの、これまでの走りを見る先（#339） */
export const ARCHIVE_VERSION: Version = 'v7'
/** 1つ前の固定コース。現在の版で未計測の結果は、こちらの計測を使う（#335・#563） */
export const PREVIOUS_VERSION: Version = 'v8'
/** アーカイブの画面（?v=k2・?v=v7）に出す、以前の固定コース。この2本だけを出し、データは、ARCHIVE_VERSION のものを読む（#333・#688） */
export const ARCHIVED_COURSES = ['oval', 'driving-school']

/** 走行履歴の過去コースの版の並び。現在の表はv9とコース集（k2）を統合した1つの表で、版のボタンは最下部に置く（#431・#439） */
export const ARCHIVE_VERSIONS: Version[] = ['v8', 'v7', 'v6', 'v5', 'v4', 'v3', 'v2', 'v1']
export const isArchiveVersion = (v: Version): boolean => ARCHIVE_VERSIONS.includes(v)
/** コース集（k2）にだけあるコース。メイン（v9）のプレビューに足し、走行はk2のデータを読む（#431・#452） */
export const COLLECTION_ONLY_COURSES = ['suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi'] // 鈴鹿南はメインのプレビューにも出す。いずれも走行データはコース集（k2）、印刷PDFはコース集のものを使う（#452・#527・#603）
/** メイン（v9）に出さないコース。オーバルは、アーカイブ（?v=k2）にある（#452）。プレビューの読み込み・走行履歴の表と合計・学習の結果の合計が、この決まりを共有する（#626・#632） */
export const MAIN_EXCLUDED_COURSES = ['oval']
/** アーカイブの画面か（?v=k2 と ?v=v7。走行履歴の版のボタンで開く、ほかの旧版は含まない。#688） */
export const isArchiveScreen = (version: Version): boolean => version === COLLECTION_VERSION || version === ARCHIVE_VERSION
/** その「版×コース」の走行を、プレビューで再生できるか。できない組み合わせへのリンクは、黙って別のコースへ置き換わるため、作らない（#626・#688） */
export const isPlayable = (version: Version, courseId: string): boolean => {
  if (isArchiveScreen(version)) return ARCHIVED_COURSES.includes(courseId)
  return !(version === DEFAULT_VERSION && MAIN_EXCLUDED_COURSES.includes(courseId))
}

/** 固定コースとアーカイブ（#333・#688）の、行き来のリンク（プレビュー・手動運転に出す）。v7からも、固定コースに戻る */
export function collectionSwitch(version: Version): { href: string; label: string } {
  return isArchiveScreen(version)
    ? { href: `?v=${DEFAULT_VERSION}`, label: '← 固定コースに戻る' }
    : { href: `?v=${COLLECTION_VERSION}`, label: 'アーカイブを見る →' }
}

/** アーカイブの画面で、以前の固定コース（オーバル・教習所）を選んでいるか */
const isArchivedCourse = (version: Version, courseId: string) => isArchiveScreen(version) && ARCHIVED_COURSES.includes(courseId)

/** 走行のデータ・コースの情報を読む版。アーカイブのオーバル・教習所はv7、メインの鈴鹿南コースなどはk2のデータを読む（#333・#452） */
export const sourceVersion = (version: Version, courseId: string): Version => {
  if (isArchivedCourse(version, courseId)) return ARCHIVE_VERSION
  return version === DEFAULT_VERSION && COLLECTION_ONLY_COURSES.includes(courseId) ? COLLECTION_VERSION : version
}

export const MM_PER_UNIT = 1.38 // 1ユニットあたりのmm（公式プレイマットの座標から導いた値）

export const VERSION_INFO: Record<Version, string> = {
  v9: '',
  v8: '旧版（v8）を表示中です。今のコース（v9）と同じ形ですが、走行制約（直進が最も速く、カーブでは遅くなる）が無い条件で計測しました。印刷用PDFがあります。',
  v7: 'アーカイブを表示中です。以前の標準のコース（v7）の、オーバルと教習所です。印刷用PDFがあります。',
  k2: 'アーカイブを表示中です。以前の標準のコース（v7）の、オーバルと教習所です。印刷用PDFがあります。',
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
export const isRealScale = (v: Version) => v === 'k1' || v === 'k2' || v === 'v3' || v === 'v4' || v === 'v5' || v === 'v6' || v === 'v7' || v === 'v8' || v === 'v9'

/** 用紙がA3だけの版（A4の印刷用PDFは無い。#256） */
export const isA3Only = (v: Version) => v === 'v6' || v === 'v7' || v === 'v8' || v === 'v9' || v === 'k1' || v === 'k2'

/** 印刷用PDFの置き場所。v5・v6・v8は版ごとのフォルダ、v4・v3は直下。v7はv6、v9はv8と同じコース（形・大きさ）なので、そのPDFを使う（#184・#563） */
export const printDir = (v: Version) => {
  if (v === 'v7') return 'print/v6/'
  if (v === 'v9') return 'print/v8/'
  if (v === 'k1' || v === 'k2') return 'print/collection/' // コース集のA3用PDF（#63）
  return v === 'v5' || v === 'v6' || v === 'v8' ? `print/${v}/` : 'print/'
}

/**
 * 古いアドレスを、いまの置き場所へ移す（#631）。アーカイブの画面（k2・v7）は、オーバルと教習所だけになった。
 * それ以外のコース（鈴鹿・筑波・もてぎ・富士）を指す古いアドレスは、トップ（v9）の同じコース・同じモデルへ移す。
 * 移す必要が無いときは null。
 * 使うのは、アーカイブの画面として開く、プレビューと手動運転だけ。情報の画面の ?v=k2 は、コース集の走行データ・印刷用PDFの置き場で、
 * 画面のリンク（sourceVersion）が作る正しい形なので、移さない。
 */
export function legacyCourseRedirect(search: string): string | null {
  const params = new URLSearchParams(search)
  const course = params.get('course')
  if (!course || !isArchiveScreen(parseVersion(params.get('v'))) || ARCHIVED_COURSES.includes(course)) return null
  params.set('v', DEFAULT_VERSION)
  return `?${params.toString()}`
}

/** 古いアドレスなら、履歴に残さず移して true を返す（その画面は、描かない）。画面の入口から、最初に呼ぶ */
export function redirectLegacyCourse(loc: Pick<Location, 'search' | 'pathname' | 'hash' | 'replace'> = location): boolean {
  const query = legacyCourseRedirect(loc.search)
  if (query === null) return false
  loc.replace(`${loc.pathname}${query}${loc.hash}`)
  return true
}

export function buildQuery(version: Version, course: string, model: string): string {
  return new URLSearchParams({ v: version, course, model }).toString()
}
