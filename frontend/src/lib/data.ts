import type { Benchmark, Course, Run } from './types'
import type { Version } from './query'

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json() as Promise<T>
}

export interface Catalog {
  bench: Course[]
  runs: Run[]
  body: number
}

/** 版ごとの、コースと結果の一覧を読む。 */
export async function loadCatalog(version: Version): Promise<Catalog> {
  const [idx, b] = await Promise.all([getJson<{ runs: Run[] }>(`results/index_${version}.json`), getJson<Benchmark>(`results/benchmark_${version}.json`)])
  return { bench: b.courses, runs: idx.runs, body: b.vehicle?.body ?? 18 }
}

/** 最初に見せるのは、完走したコースが多く、合計タイムが短いAI（完走が少ないものの合計は、短く見えてしまうため）。 */
export function pickDefaultRun(runs: Run[]): Run {
  const ppo = runs
    .filter((r) => r.kind === 'ppo' && r.summary.total_time != null)
    .sort((x, y) => y.summary.completed - x.summary.completed || (x.summary.total_time as number) - (y.summary.total_time as number))
  return ppo[0] ?? runs[0]
}

/** アドレスの指定（?course=&model=）から、選ぶコースと結果を決める。指定が無い・無効なときは、既定を使う。 */
export function resolveSelection(params: URLSearchParams, c: Catalog): { runId: string; courseId: string } {
  const model = params.get('model')
  const course = params.get('course')
  return {
    runId: c.runs.some((r) => r.id === model) ? (model as string) : pickDefaultRun(c.runs).id,
    courseId: c.bench.some((x) => x.id === course) ? (course as string) : c.bench[0].id,
  }
}
