import type { Version } from './query'
import type { Run } from './types'

// タイム表の、版ごとの説明（以前の app/results.html と同じ文面）
export const RESULTS_VERSION_INFO: Record<Version, string> = {
  k2: '国内のカートコースを、A3に収まる形にしたものです。固定コースの結果を、同じ条件（走行制約あり）で計り直したもので、固定コースとは別に数えます。',
  k1: '国内のカートコースを、A3に収まる形にしたものです。固定コースの結果を、同じ条件で計り直したもので、固定コースとは別に数えます。',
  v9: '富士スピードウェイ・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・モビリティリゾートもてぎの5コースです（v9とコース集を統合した表）。合計は、この5コースの合計です。走行制約で、直進が最も速く、カーブではハンドルを切るほど遅くなり、最も急なハンドルでは速度が今の1/5になります。v8〜旧v1の過去コースは、画面の最下部のアーカイブから見られます。',
  v8: 'オーバル・富士スピードウェイ・鈴鹿サーキット・鈴鹿南コースの4コースです（v8とコース集を統合した表）。走行制約が無い条件で計測しました。',
  v7: 'オーバル・富士スピードウェイ・教習所の3コースです。形・大きさ・道幅は、v6と同じです。違うのは、車に旋回の限界（速さと曲がりの強さの積の上限）を入れたことです。速いまま急カーブに入ると、曲がりきれず、外へ膨らみます。v6以前の結果とは、比べられません。',
  v6: 'オーバル・富士スピードウェイ・教習所の3コースです。v5と同じ形を、A3横（公式プレイマットと同じ用紙）に収まる最大の大きさにしました。道幅も、A4版の約1.44倍です（約52mm・約32mm・約28mm）。選択式の前進は、1回20ユニット（約28mm）までです。',
  v5: 'オーバル・富士スピードウェイ・教習所の3コースです。富士と教習所は、利用者が提供した図（SVG）の形を、A4に収まるよう縮小して作りました（道幅は、約22mmと約19mm）。選択式の前進は、1回20ユニット（約28mm）までです。',
  v4: '手で設計した3コース（オーバル・富士スピードウェイ・教習所）です。A4横1枚に、実寸で収まります。toio本体と速さは、公式の仕様どおり（実寸）です。印刷してそのまま実機で走らせられます。',
  v3: 'ランダムに作った5コースです。A4横1枚に、実寸で収まります。toio本体と速さは、公式の仕様どおり（実寸）です。印刷してそのまま実機で走らせられます。',
  v2: '公式プレイマットに収まる大きさのコースです。toio本体と速さは、仮置きの値で計測しました。実寸のv3とは比べられません。',
  v1: '最初に作った固定コースです。公式プレイマットには載らない大きさのため、印刷用PDFはありません。比較のために残しています。',
}

export const formatTime = (t: number | null | undefined): string => (t == null ? '未完走' : t.toFixed(2))

export const UNMEASURED = '未計測'

/** 結果の、そのコースのタイムの文字。その版で計測していない結果は「未計測」（未完走とは、分ける。#339） */
export const lapTimeText = (run: Pick<Run, 'summary' | 'unmeasured' | 'unmeasuredCourses'>, courseId: string): string =>
  run.unmeasured || run.unmeasuredCourses?.includes(courseId) ? UNMEASURED : formatTime(run.summary.lap_times?.[courseId])

export const shortCourseLabel = (label: string): string => label.replace('易しい', '易').replace('標準', '標').replace('難しい', '難')

/** 走行履歴の見出し用に、コース名へ改行を入れて列の幅を抑える（#448） */
const COURSE_HEADER_LINES: Record<string, string[]> = {
  富士スピードウェイ: ['富士', 'スピードウェイ'],
  鈴鹿サーキット: ['鈴鹿', 'サーキット'],
  鈴鹿南コース: ['鈴鹿', '南コース'],
  筑波サーキット: ['筑波', 'サーキット'],
}
export const courseHeaderLines = (label: string): string[] => COURSE_HEADER_LINES[shortCourseLabel(label)] ?? [shortCourseLabel(label)]

/** タイムの一覧から、完走数と合計を数える（未完走の null は、入れない）。合計は、表の数字（小数2桁）の足し算と同じになるよう、丸める */
export function countTimes(times: (number | null)[]): { completed: number; total_time: number | null } {
  const done = times.filter((t): t is number => t != null)
  return { completed: done.length, total_time: done.length ? Math.round(done.reduce((x, y) => x + y, 0) * 100) / 100 : null }
}

/** コースごとの、いちばん速いタイム（完走した結果が無ければ null）。 */
export function bestTimes(courseIds: string[], runs: { summary: { lap_times?: Record<string, number | null> } }[]): Record<string, number | null> {
  const best: Record<string, number | null> = {}
  for (const id of courseIds) {
    const ts = runs.map((r) => r.summary.lap_times?.[id]).filter((t): t is number => t != null)
    best[id] = ts.length ? Math.min(...ts) : null
  }
  return best
}
