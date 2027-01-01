import { afterEach, describe, expect, it, vi } from 'vitest'
import { lapSource, loadCatalog, loadPlayableCatalog, mergeCatalogs, pickDefaultRun, pickFastestAiRun, previewCourses, resolveSelection, resultsUrl, type Catalog } from './data'
import type { Run } from './types'

const run = (id: string, kind: string, completed: number, total: number | null): Run => ({
  id, name: id, kind, created: '2026-12-22T00:00:00+00:00', summary: { completed, total_time: total },
})
const catalog: Catalog = {
  bench: [{ id: 'oval', label: 'o', width: 1, length: 1, min_radius_ratio: 1, centerline: [] }, { id: 'fuji', label: 'f', width: 1, length: 1, min_radius_ratio: 1, centerline: [] }],
  runs: [run('pp', 'pure-pursuit', 3, 10), run('a', 'ppo', 2, 8), run('b', 'ppo', 3, 12)],
  body: 23,
}

describe('resultsUrl（結果データの最新化。#471）', () => {
  it('結果データへビルド時刻を付け、配信ごとに保存へ当たらないようにする', () => {
    expect(resultsUrl('results/index_v9.json', '2026-12-26T01:45:16.000Z')).toBe('results/index_v9.json?build=20261226014516000')
    expect(resultsUrl('results/ppo/laps_v9.json', '2026-12-26T01:45:16.000Z')).toBe('results/ppo/laps_v9.json?build=20261226014516000')
  })
  it('ビルド時刻が無いときと、結果データ以外は、そのままにする', () => {
    expect(resultsUrl('results/index_v9.json', '')).toBe('results/index_v9.json')
    expect(resultsUrl('other.json', '2026-12-26T01:45:16.000Z')).toBe('other.json')
  })
})

describe('pickDefaultRun', () => {
  it('完走が多く、合計タイムが短いPPOを選ぶ。完走が少ないものは、合計が短くても選ばない', () => {
    expect(pickDefaultRun(catalog.runs).id).toBe('b')
  })
  it('PPOが無いときは、先頭', () => {
    expect(pickDefaultRun([catalog.runs[0]]).id).toBe('pp')
  })
})

describe('pickFastestAiRun（AI最速。#438）', () => {
  it('計測済みのPPOから、完走が多く合計が短いものを選ぶ。基準や未計測は選ばない', () => {
    const runs = [...catalog.runs, run('x', 'ppo', 0, null), run('y', 'ppo', 3, 11)]
    expect(pickFastestAiRun(runs)?.id).toBe('y')
  })
  it('計測済みのPPOが無ければ、undefined', () => {
    expect(pickFastestAiRun([catalog.runs[0], run('x', 'ppo', 0, null)])).toBeUndefined()
  })
})

describe('resolveSelection', () => {
  it('アドレスの指定を使う', () => {
    expect(resolveSelection(new URLSearchParams('course=fuji&model=a'), catalog)).toEqual({ courseId: 'fuji', runId: 'a', missingCourse: null })
  })
  it('指定が無い・無効なときは、最初のコースと、既定のAI', () => {
    expect(resolveSelection(new URLSearchParams(''), catalog)).toEqual({ courseId: 'oval', runId: 'b', missingCourse: null })
    expect(resolveSelection(new URLSearchParams('course=x&model=y'), catalog)).toEqual({ courseId: 'oval', runId: 'b', missingCourse: 'x' })
  })
})

describe('mergeCatalogs（v9とコース集の統合。#431）', () => {
  const course = (id: string) => ({ id, label: id, width: 1, length: 1, min_radius_ratio: 1, centerline: [] as [number, number][] })
  const main: Catalog = {
    bench: [course('fuji'), course('suzuka-circuit')], body: 23,
    runs: [
      { id: 'ai', name: 'AI', kind: 'ppo', created: '2026-12-22T00:00:00+00:00', unmeasured: true, summary: { completed: 0, courses: 2, total_time: null, lap_times: {} } },
      { id: 'pp', name: 'PP', kind: 'pure_pursuit', created: '2026-12-22T00:00:00+00:00', summary: { completed: 2, courses: 2, total_time: 15, lap_times: { fuji: 5, 'suzuka-circuit': 10 } } },
    ],
  }
  const collection: Catalog = {
    bench: [course('suzuka-south'), course('suzuka-circuit')], body: 23,
    runs: [
      { id: 'ai', name: 'AI', kind: 'ppo', created: '2026-12-22T00:00:00+00:00', summary: { completed: 1, courses: 2, total_time: 8, lap_times: { 'suzuka-south': 8, 'suzuka-circuit': null } } },
      { id: 'pp', name: 'PP', kind: 'pure_pursuit', created: '2026-12-22T00:00:00+00:00', summary: { completed: 2, courses: 2, total_time: 19, lap_times: { 'suzuka-south': 9, 'suzuka-circuit': 10 } } },
    ],
  }
  it('コースは重ならない全パターン、結果は同じidを1行にまとめ、未計測のコースを分ける', () => {
    const merged = mergeCatalogs(main, collection)
    expect(merged.bench.map((c) => c.id)).toEqual(['fuji', 'suzuka-circuit', 'suzuka-south'])
    expect(merged.runs).toHaveLength(2)
    const ai = merged.runs[0]
    expect(ai.unmeasured).toBe(false)
    expect(ai.unmeasuredCourses).toEqual(['fuji'])
    expect(ai.summary).toMatchObject({ completed: 1, courses: 3, total_time: 8 })
    expect(ai.summary.lap_times).toEqual({ fuji: null, 'suzuka-circuit': null, 'suzuka-south': 8 })
    const pp = merged.runs[1]
    expect(pp.unmeasuredCourses).toEqual([])
    expect(pp.summary).toMatchObject({ completed: 3, courses: 3, total_time: 24 })
  })
  it('共通のコースの計測が、コース集にだけあるときは、走行もコース集のデータを読む（#632）', () => {
    const merged = mergeCatalogs(main, collection)
    const row = (id: string) => merged.runs.find((r) => r.id === id)
    expect(lapSource('v9', 'suzuka-south', row('pp'))).toBe('k2')
    expect(lapSource('v9', 'suzuka-circuit', row('pp'))).toBe('v9')
    const only = mergeCatalogs(
      { ...main, runs: [{ ...main.runs[0], summary: { completed: 0, total_time: null, lap_times: {} } }] },
      { ...collection, runs: [{ ...collection.runs[0], summary: { completed: 1, total_time: 7, lap_times: { 'suzuka-circuit': 7 } } }] },
    )
    expect(lapSource('v9', 'suzuka-circuit', only.runs[0])).toBe('k2')
  })
  it('オーバルは、列にも合計・完走数にも入れない。合計は、残る5コースの数字の足し算（#632）', () => {
    const five = ['fuji', 'suzuka-circuit', 'suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi']
    const row = (lap_times: Record<string, number>): Run => ({ id: 'pp', name: 'PP', kind: 'pure_pursuit', created: '2026-12-22T00:00:00+00:00', summary: { completed: 0, total_time: null, lap_times } })
    const merged = mergeCatalogs(
      { body: 23, bench: ['oval', 'fuji', 'suzuka-circuit'].map(course), runs: [row({ oval: 5.35, fuji: 7.9, 'suzuka-circuit': 11.7 })] },
      { body: 23, bench: ['suzuka-south', 'suzuka-circuit', 'tsukuba-circuit', 'mobility-resort-motegi'].map(course), runs: [row({ 'suzuka-south': 12.2, 'suzuka-circuit': 11.7, 'tsukuba-circuit': 11, 'mobility-resort-motegi': 12.3 })] },
    )
    expect(merged.bench.map((c) => c.id)).toEqual(five)
    expect(Object.keys(merged.runs[0].summary.lap_times ?? {})).toEqual(five)
    expect(merged.runs[0].summary).toMatchObject({ completed: 5, courses: 5, total_time: 55.1 })
  })
})

describe('loadPlayableCatalog（プレビューのコース。#452）', () => {
  afterEach(() => vi.unstubAllGlobals())
  const benchOf = (ids: string[]) => ({ courses: ids.map((id) => ({ id, label: id, width: 1, length: 1, min_radius_ratio: 1, centerline: [] })), vehicle: { body: 23 } })
  const mockFetch = () => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const version = /_(v7|v9|k2)\.json/.exec(url)?.[1]
    let body: unknown = { runs: [{ id: `run-${version}`, summary: { lap_times: {} } }] }
    if (url.includes('benchmark_v9')) body = benchOf(['oval', 'fuji', 'suzuka-circuit'])
    else if (url.includes('benchmark_k2')) body = benchOf(['suzuka-south', 'suzuka-circuit', 'tsukuba-circuit', 'mobility-resort-motegi'])
    else if (url.includes('benchmark_v7')) body = benchOf(['oval', 'fuji', 'driving-school'])
    return { ok: true, status: 200, json: async () => body } as Response
  }))
  it('メイン（v9）は、オーバルを出さず、鈴鹿南コース・筑波サーキット・もてぎを足す（#538・#614）', async () => {
    mockFetch()
    const c = await loadPlayableCatalog('v9')
    expect(c.bench.map((x) => x.id)).toEqual(['fuji', 'suzuka-circuit', 'suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi'])
  })
  it('AI最速と、初めに見せるモデルは、オーバルを除いた5コースの合計で選ぶ（#632）', async () => {
    const ai = (id: string, lap_times: Record<string, number>) => ({ id, name: id, kind: 'ppo', created: '2026-12-22T00:00:00+00:00', summary: { completed: Object.keys(lap_times).length, total_time: Object.values(lap_times).reduce((a, b) => a + b, 0), lap_times } })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      let body: unknown
      if (url.includes('benchmark_v9')) body = benchOf(['oval', 'fuji', 'suzuka-circuit'])
      else if (url.includes('benchmark_k2')) body = benchOf(['suzuka-south', 'suzuka-circuit', 'tsukuba-circuit', 'mobility-resort-motegi'])
      // oval-fast は、オーバルを含む3コースでは速いが、5コースでは遅い
      else if (url.includes('index_v9')) body = { runs: [ai('oval-fast', { oval: 1, fuji: 6, 'suzuka-circuit': 6 }), ai('five-fast', { oval: 20, fuji: 5, 'suzuka-circuit': 5 })] }
      else body = { runs: ['oval-fast', 'five-fast'].map((id) => ai(id, { 'suzuka-south': 5, 'suzuka-circuit': 5, 'tsukuba-circuit': 5, 'mobility-resort-motegi': 5 })) }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    const c = await loadPlayableCatalog('v9')
    expect(c.runs.map((r) => r.summary.total_time)).toEqual([27, 25])
    expect(pickFastestAiRun(c.runs)?.id).toBe('five-fast')
    expect(pickDefaultRun(c.runs).id).toBe('five-fast')
  })
  it.each(['k2', 'v7'] as const)('アーカイブ（%s）は、オーバルと教習所だけ。結果の一覧とコースは、v7のデータを読む（#688）', async (v) => {
    mockFetch()
    const c = await loadPlayableCatalog(v)
    expect(c.bench.map((x) => x.id)).toEqual(['oval', 'driving-school'])
    expect(c.runs.map((r) => r.id)).toEqual(['run-v7'])
  })
  it('コース一覧は、メイン・アーカイブとも、previewCourses が決める（#688）', () => {
    const main = benchOf(['oval', 'fuji', 'suzuka-circuit']).courses
    const collection = benchOf(['suzuka-south', 'suzuka-circuit', 'tsukuba-circuit', 'mobility-resort-motegi']).courses
    expect(previewCourses('v9', main, collection).map((x) => x.id)).toEqual(['fuji', 'suzuka-circuit', 'suzuka-south', 'tsukuba-circuit', 'mobility-resort-motegi'])
    const old = benchOf(['oval', 'fuji', 'driving-school']).courses
    for (const v of ['k2', 'v7'] as const) expect(previewCourses(v, old).map((x) => x.id)).toEqual(['oval', 'driving-school'])
    expect(previewCourses('v8', old).map((x) => x.id), '旧版は、その版のコースのまま').toEqual(['oval', 'fuji', 'driving-school'])
  })
})

describe('loadCatalog（筑波サーキットも出す。#538）', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('筑波サーキットは選択できるため外さず、合計もそのまま出す（#538）', async () => {
    const course = (id: string) => ({ id, label: id, width: 1, length: 1, min_radius_ratio: 1, centerline: [] })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('benchmark_k2')
        ? { courses: [course('suzuka-south'), course('suzuka-circuit'), course('tsukuba-circuit')], vehicle: { body: 23 } }
        : {
            runs: [{
              id: 'pp', name: 'PP', kind: 'pure_pursuit', created: '2026-12-22T00:00:00+00:00',
              summary: {
                completed: 3, courses: 3, total_time: 30,
                lap_times: { 'suzuka-south': 10, 'suzuka-circuit': 12, 'tsukuba-circuit': 8 },
                respawns: { 'suzuka-south': 1, 'suzuka-circuit': 2, 'tsukuba-circuit': 3 },
              },
            }],
          }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    const c = await loadCatalog('k2')
    expect(c.bench.map((x) => x.id)).toEqual(['suzuka-south', 'suzuka-circuit', 'tsukuba-circuit'])
    expect(c.runs[0].summary).toEqual({
      completed: 3, courses: 3, total_time: 30,
      lap_times: { 'suzuka-south': 10, 'suzuka-circuit': 12, 'tsukuba-circuit': 8 },
      respawns: { 'suzuka-south': 1, 'suzuka-circuit': 2, 'tsukuba-circuit': 3 },
    })
  })
})

describe('resolveSelection: 存在しないコースの指定（#626）', () => {
  it('指定されたコースが、この版に無いときは、その名前を返す（黙って置き換えない）', () => {
    const sel = resolveSelection(new URLSearchParams('course=nowhere&model=a'), catalog)
    expect(sel.missingCourse).toBe('nowhere')
    expect(sel.courseId).toBe('oval') // 先頭のコースへ置き換える。置き換えたことは、画面に出す
  })
  it('コースの指定が無いとき・有るコースのときは、null', () => {
    expect(resolveSelection(new URLSearchParams('model=a'), catalog).missingCourse).toBeNull()
    expect(resolveSelection(new URLSearchParams('course=fuji'), catalog).missingCourse).toBeNull()
  })
})
