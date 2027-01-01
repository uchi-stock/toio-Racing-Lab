import type { Benchmark, Course, Run } from './types'
import { ARCHIVE_VERSION, COLLECTION_ONLY_COURSES, COLLECTION_VERSION, DEFAULT_VERSION, MAIN_EXCLUDED_COURSES, isArchiveScreen, isPlayable, sourceVersion, type Version } from './query'
import { DEFAULT_VEHICLE, type Vehicle } from './play'
import { countTimes } from './results'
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

/** 版ごとの、コースと結果の一覧を読む。筑波サーキットも含む（#538。PPO17件は未計測と表示する）。 */
export async function loadCatalog(version: Version): Promise<Catalog> {
  const [idx, b] = await Promise.all([getJson<{ runs: Run[] }>(`results/index_${version}.json`), getJson<Benchmark>(`results/benchmark_${version}.json`)])
  const v = b.vehicle
  return {
    bench: b.courses,
    runs: idx.runs,
    body: v?.body ?? 18,
    vehicle: { wheelBase: v?.wheel_base ?? DEFAULT_VEHICLE.wheelBase, maxSpeed: v?.max_speed ?? DEFAULT_VEHICLE.maxSpeed, body: v?.body ?? DEFAULT_VEHICLE.body },
  }
}

/**
 * 走行履歴の現在の表（#431）。v8とコース集（k1）を、1つの表に統合する。
 * コースは重ならない全パターン（鈴鹿サーキットは共通なので1列）。結果は同じidを1行にまとめ、
 * タイムはコースごとに合わせる。片方で計測していないコースは「未計測」にする。
 * オーバルは、列にも合計にも入れない（#632。走行データは、消さない）。
 */
export function mergeCatalogs(main: Catalog, collection: Catalog): Catalog {
  const bench = [...main.bench, ...collection.bench.filter((c) => !main.bench.some((m) => m.id === c.id))]
    .filter((c) => !MAIN_EXCLUDED_COURSES.includes(c.id))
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
  const collectionCourses: string[] = []
  for (const c of bench) {
    const inMain = main.bench.some((m) => m.id === c.id)
    const cell = courseCell(c.id, inMain ? a : b, inMain ? b : a)
    lap[c.id] = cell.time
    if (cell.respawns != null) respawns[c.id] = cell.respawns
    if (cell.unmeasured) unmeasuredCourses.push(c.id)
    if (inMain && onlyInCollection(c.id, a, b)) collectionCourses.push(c.id)
  }
  return {
    ...a, unmeasured: unmeasuredCourses.length === bench.length, unmeasuredCourses, collectionCourses,
    summary: { ...countTimes(Object.values(lap)), courses: bench.length, lap_times: lap, respawns },
  }
}

/** 固定コースと共通のコースで、固定コースの版には計測が無く、コース集にだけあるか */
function onlyInCollection(courseId: string, main: Run, collection?: Run): boolean {
  const mine = main.summary.lap_times
  const theirs = collection?.summary.lap_times
  if (!theirs || !(courseId in theirs) || mine?.[courseId] != null) return false
  return theirs[courseId] != null || !(mine && courseId in mine)
}

/** その走行を読む版。現在の表で、コース集にだけ計測があるコースは、コース集のデータを読む（#632） */
export function lapSource(version: Version, courseId: string, run?: Run): Version {
  return run?.collectionCourses?.includes(courseId) ? COLLECTION_VERSION : sourceVersion(version, courseId)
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
 * プレビュー・手動運転で、選べるコースの一覧。メインもアーカイブも、この関数が決める（#688）。
 * bench は、その画面が読む版のコース。collection は、メインに足すコース集（k2）のコース。
 * メイン（v9）は、富士・鈴鹿サーキット・鈴鹿南コース・筑波サーキット・モビリティリゾートもてぎの5本。
 * オーバルは出さず、鈴鹿南コース・筑波サーキット・もてぎはコース集の形状を足す（#538・#614）。
 * アーカイブ（k2・v7）は、オーバル・教習所の2本だけ。旧版は、その版のコースのまま。
 */
export function previewCourses(version: Version, bench: Course[], collection: Course[] = []): Course[] {
  const added = version === DEFAULT_VERSION ? collection.filter((c) => COLLECTION_ONLY_COURSES.includes(c.id)) : []
  return [...bench.filter((c) => isPlayable(version, c.id)), ...added]
}

/**
 * プレビュー・手動運転で、選べるコースと結果の一覧を読む（#452）。
 * アーカイブ（?v=k2・?v=v7）は、結果の一覧もコースも、v7のデータを読む（#688）。
 * 現在の版（v9）の結果は、走行履歴と同じ5コースにそろえて、合計を数える（#632。最速AIと、初めに見せるモデルが、この合計で決まる）。
 * 情報の画面と、走行履歴の旧版の表は、版のコースだけの loadCatalog を使う。
 */
export async function loadPlayableCatalog(version: Version): Promise<Catalog> {
  if (version !== DEFAULT_VERSION) {
    const catalog = await loadCatalog(isArchiveScreen(version) ? ARCHIVE_VERSION : version)
    return { ...catalog, bench: previewCourses(version, catalog.bench) }
  }
  const [main, collection] = await Promise.all([loadCatalog(DEFAULT_VERSION), loadCatalog(COLLECTION_VERSION)])
  return { ...main, runs: mergeCatalogs(main, collection).runs, bench: previewCourses(version, main.bench, collection.bench) }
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
export function resolveSelection(params: URLSearchParams, c: Catalog): { runId: string; courseId: string; missingCourse: string | null } {
  const model = params.get('model')
  const course = params.get('course')
  const courseFound = c.bench.some((x) => x.id === course)
  return {
    runId: c.runs.some((r) => r.id === model) ? (model as string) : pickDefaultRun(c.runs).id,
    courseId: courseFound ? (course as string) : c.bench[0].id,
    // 指定されたコースが、この版に無いとき。別のコースへ置き換えたことを、画面に出すため（#626）
    missingCourse: course && !courseFound ? course : null,
  }
}
