import type { Benchmark, Course, Run } from './types'
import { ARCHIVED_COURSE, ARCHIVE_VERSION, COLLECTION_VERSION, type Version } from './query'
import { DEFAULT_VEHICLE, type Vehicle } from './play'

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json() as Promise<T>
}

export interface Catalog {
  bench: Course[]
  runs: Run[]
  body: number
  vehicle?: Vehicle // 手動運転の計算に使う、車両の数値（結果のデータに無いときは、実寸の既定値）
}

/** 版ごとの、コースと結果の一覧を読む。 */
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
 * プレビュー・手動運転で、選べるコースと結果の一覧を読む。アーカイブの画面（コース集）には、教習所（v7）も並べる（#333）。
 * 走行結果の表・情報の画面は、版のコースだけの loadCatalog を使う（表の列は、変えない）。
 */
export async function loadPlayableCatalog(version: Version): Promise<Catalog> {
  if (version !== COLLECTION_VERSION) return loadCatalog(version)
  const [catalog, old] = await Promise.all([loadCatalog(version), getJson<Benchmark>(`results/benchmark_${ARCHIVE_VERSION}.json`)])
  return { ...catalog, bench: [...catalog.bench, ...old.courses.filter((c) => c.id === ARCHIVED_COURSE)] }
}

/** 最初に見せるのは、完走したコースが多く、合計タイムが短いAI（完走が少ないものの合計は、短く見えてしまうため）。 */
export function pickDefaultRun(runs: Run[]): Run {
  const ppo = runs
    .filter((r) => r.kind === 'ppo' && r.summary.total_time != null)
    .sort((x, y) => y.summary.completed - x.summary.completed || (x.summary.total_time as number) - (y.summary.total_time as number))
  if (ppo[0]) return ppo[0]
  // 計測したAIが無い版（v8。#339）では、再生できるもの（メインを先に）を見せる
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
