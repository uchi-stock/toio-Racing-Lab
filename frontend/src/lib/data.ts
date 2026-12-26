import type { Benchmark, Course, Run } from './types'
import { ARCHIVED_COURSES, ARCHIVE_VERSION, COLLECTION_VERSION, DEFAULT_VERSION, type Version } from './query'
import { DEFAULT_VEHICLE, type Vehicle } from './play'
import { BUILD_TIME } from './version'

/**
 * 結果データのURLへ、ビルド時刻を付ける（#471）。
 * Service Workerは結果を保存するため、URLが同じだと配信直後に古い結果が先に返り、
 * 計測済みになった後も「未計測」が残ったり、走行を再生できなかったりする。
 * ビルドごとにURLを変えると、新しい配信では保存に当たらず最新を取り、
 * 同じ配信では圏外でも保存した結果を使える。
 */
export function resultsUrl(url: string, buildTime: string = BUILD_TIME): string {
  const build = buildTime.replace(/\D/g, '')
  if (!build || !url.startsWith('results/')) return url
  return `${url}?build=${build}`
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(resultsUrl(url))
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json() as Promise<T>
}

export interface Catalog {
  bench: Course[]
  runs: Run[]
  body: number
  vehicle?: Vehicle // 手動運転の計算に使う、車両の数値（結果のデータに無いときは、実寸の既定値）
}

/**
 * まだ出さないコース（#530）。形のデータはあっても、印刷PDFの配布と全モデルの計測が
 * そろうまでは、コース選択・走行履歴・情報画面などに反映しない。作成は後回しでよい。
 * 筑波サーキットは、印刷PDFは追加済みだが、PPO17件が未計測（#506・#521・#527）。
 * そろったら、ここから外すだけで戻せる。データ自体は消さない。
 */
export const UNREADY_COURSES = ['tsukuba-circuit']

export const isReadyCourse = (c: Course) => !UNREADY_COURSES.includes(c.id)

/** 未完成コースを外し、合計も表示するコース分にそろえる。 */
function excludeUnreadyCourses(courses: Course[], runs: Run[]): { bench: Course[]; runs: Run[] } {
  const bench = courses.filter(isReadyCourse)
  if (bench.length === courses.length) return { bench, runs }
  const readyIds = new Set(bench.map((c) => c.id))
  return {
    bench,
    runs: runs.map((r) => {
      if (!r.summary.lap_times) return r
      const lap_times = Object.fromEntries(Object.entries(r.summary.lap_times).filter(([id]) => readyIds.has(id)))
      const respawns = r.summary.respawns
        ? Object.fromEntries(Object.entries(r.summary.respawns).filter(([id]) => readyIds.has(id)))
        : undefined
      const done = Object.values(lap_times).filter((x): x is number => x != null)
      return {
        ...r,
        summary: {
          ...r.summary, completed: done.length, courses: bench.length,
          total_time: done.length ? done.reduce((x, y) => x + y, 0) : null, lap_times, respawns,
        },
      }
    }),
  }
}

/** 版ごとの、コースと結果の一覧を読む。未完成コースは出さない（#530）。 */
export async function loadCatalog(version: Version): Promise<Catalog> {
  const [idx, b] = await Promise.all([getJson<{ runs: Run[] }>(`results/index_${version}.json`), getJson<Benchmark>(`results/benchmark_${version}.json`)])
  const v = b.vehicle
  const { bench, runs } = excludeUnreadyCourses(b.courses, idx.runs)
  return {
    bench,
    runs,
    body: v?.body ?? 18,
    vehicle: { wheelBase: v?.wheel_base ?? DEFAULT_VEHICLE.wheelBase, maxSpeed: v?.max_speed ?? DEFAULT_VEHICLE.maxSpeed, body: v?.body ?? DEFAULT_VEHICLE.body },
  }
}

/**
 * 走行履歴の現在の表（#431）。v8とコース集（k1）を、1つの表に統合する。
 * コースは重ならない全パターン（鈴鹿サーキットは共通なので1列）。結果は同じidを1行にまとめ、
 * タイムはコースごとに合わせる。片方で計測していないコースは「未計測」にする。
 */
export function mergeCatalogs(main: Catalog, collection: Catalog): Catalog {
  const bench = [...main.bench, ...collection.bench.filter((c) => !main.bench.some((m) => m.id === c.id))]
  const byId = new Map(collection.runs.map((r) => [r.id, r]))
  const runs = main.runs.map((r) => mergeRun(bench, main, r, byId.get(r.id)))
  for (const r of collection.runs) if (!main.runs.some((m) => m.id === r.id)) runs.push(mergeRun(bench, main, r, r))
  return { ...main, bench, runs }
}

/** 同じidの結果を、コースごとに合わせて1行にする */
function mergeRun(bench: Course[], main: Catalog, a: Run, b?: Run): Run {
  const lap: Record<string, number | null> = {}
  const respawns: Record<string, number> = {}
  const unmeasuredCourses: string[] = []
  for (const c of bench) {
    const inMain = main.bench.some((m) => m.id === c.id)
    const cell = courseCell(c.id, inMain ? a : b, inMain ? b : a)
    lap[c.id] = cell.time
    if (cell.respawns != null) respawns[c.id] = cell.respawns
    if (cell.unmeasured) unmeasuredCourses.push(c.id)
  }
  const done = Object.values(lap).filter((x): x is number => x != null)
  return {
    ...a, unmeasured: unmeasuredCourses.length === bench.length, unmeasuredCourses,
    summary: { completed: done.length, courses: bench.length, total_time: done.length ? done.reduce((x, y) => x + y, 0) : null, lap_times: lap, respawns },
  }
}

/** 1コース分のタイム。共通コースは、片方で計測していれば未完走（未計測ではない） */
function courseCell(courseId: string, src?: Run, other?: Run) {
  const laps = [src?.summary.lap_times, other?.summary.lap_times]
  const time = laps.map((l) => l?.[courseId]).find((x) => x != null) ?? null
  const measured = laps.some((l) => l && courseId in l)
  const respawns = [src, other].map((r) => r?.summary.respawns?.[courseId]).find((x) => x != null)
  return { time, respawns, unmeasured: time == null && !measured }
}

/** 走行履歴の現在の表を読む（v8＋コース集の統合。#431） */
export async function loadMergedCatalog(): Promise<Catalog> {
  const [main, collection] = await Promise.all([loadCatalog(DEFAULT_VERSION), loadCatalog(COLLECTION_VERSION)])
  return mergeCatalogs(main, collection)
}

/**
 * プレビュー・手動運転で、選べるコースと結果の一覧を読む（#452）。
 * メイン（v8）は、富士・鈴鹿サーキット・鈴鹿南コースの3本。オーバルは出さず、鈴鹿南コースはコース集（k1）の形状を足す。
 * アーカイブの画面（コース集）には、オーバル・教習所（v7）も並べる（#333）。
 * 走行履歴の表・情報の画面は、版のコースだけの loadCatalog を使う（表の列は、変えない）。
 */
export async function loadPlayableCatalog(version: Version): Promise<Catalog> {
  if (version === DEFAULT_VERSION) {
    const [catalog, collection] = await Promise.all([loadCatalog(version), getJson<Benchmark>(`results/benchmark_${COLLECTION_VERSION}.json`)])
    const bench = [...catalog.bench.filter((c) => c.id !== 'oval'), ...collection.courses.filter((c) => c.id === 'suzuka-south' && isReadyCourse(c))]
    return { ...catalog, bench }
  }
  if (version !== COLLECTION_VERSION) return loadCatalog(version)
  const [catalog, old] = await Promise.all([loadCatalog(version), getJson<Benchmark>(`results/benchmark_${ARCHIVE_VERSION}.json`)])
  return { ...catalog, bench: [...catalog.bench, ...old.courses.filter((c) => ARCHIVED_COURSES.includes(c.id))] }
}

/** AI（PPO）の最速モデル。完走したコースが多く、合計タイムが短いもの（完走が少ないものの合計は、短く見えてしまうため。#438）。 */
export function pickFastestAiRun(runs: Run[]): Run | undefined {
  return runs
    .filter((r) => r.kind === 'ppo' && r.summary.total_time != null)
    .sort((x, y) => y.summary.completed - x.summary.completed || (x.summary.total_time as number) - (y.summary.total_time as number))[0]
}

/** 最初に見せるのは、AIの最速モデル。 */
export function pickDefaultRun(runs: Run[]): Run {
  const fastest = pickFastestAiRun(runs)
  if (fastest) return fastest
  // 計測したAIが無い版（#339）では、再生できるもの（メインを先に）を見せる
  const measured = runs.filter((r) => !r.unmeasured)
  return measured.find((r) => !r.archived) ?? measured[0] ?? runs[0]
}

/** ボタンに出す名前。カッコ付きの補足（全角・半角）は、付けない（#228）。補足だけの名前は、そのまま出す。 */
export function shortRunName(name: string): string {
  let depth = 0
  let out = ''
  for (const ch of name) {
    if (ch === '（' || ch === '(') depth++
    else if ((ch === '）' || ch === ')') && depth > 0) depth--
    else if (depth === 0) out += ch
  }
  return out.split(/\s+/).filter(Boolean).join(' ') || name
}

/** メイン（選択欄に出す）と、アーカイブ（別枠）に分ける。アーカイブの印が無い古い結果は、メインに入る。 */
export function splitRuns<R extends { archived?: boolean }>(runs: R[]): { main: R[]; archive: R[] } {
  return { main: runs.filter((r) => !r.archived), archive: runs.filter((r) => r.archived) }
}

/** アドレスの指定（?course=&model=から、選ぶコースと結果を決める。指定が無い・無効なときは、既定を使う。 */
export function resolveSelection(params: URLSearchParams, c: Catalog): { runId: string; courseId: string } {
  const model = params.get('model')
  const course = params.get('course')
  return {
    runId: c.runs.some((r) => r.id === model) ? (model as string) : pickDefaultRun(c.runs).id,
    courseId: c.bench.some((x) => x.id === course) ? (course as string) : c.bench[0].id,
  }
}
