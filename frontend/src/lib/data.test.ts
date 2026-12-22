import { describe, expect, it } from 'vitest'
import { pickDefaultRun, resolveSelection, type Catalog } from './data'
import type { Run } from './types'

const run = (id: string, kind: string, completed: number, total: number | null): Run => ({
  id, name: id, kind, created: '2026-12-22T00:00:00+00:00', summary: { completed, total_time: total },
})
const catalog: Catalog = {
  bench: [{ id: 'oval', label: 'o', width: 1, length: 1, min_radius_ratio: 1, centerline: [] }, { id: 'fuji', label: 'f', width: 1, length: 1, min_radius_ratio: 1, centerline: [] }],
  runs: [run('pp', 'pure-pursuit', 3, 10), run('a', 'ppo', 2, 8), run('b', 'ppo', 3, 12)],
  body: 23,
}

describe('pickDefaultRun', () => {
  it('完走が多く、合計タイムが短いPPOを選ぶ。完走が少ないものは、合計が短くても選ばない', () => {
    expect(pickDefaultRun(catalog.runs).id).toBe('b')
  })
  it('PPOが無いときは、先頭', () => {
    expect(pickDefaultRun([catalog.runs[0]]).id).toBe('pp')
  })
})

describe('resolveSelection', () => {
  it('アドレスの指定を使う', () => {
    expect(resolveSelection(new URLSearchParams('course=fuji&model=a'), catalog)).toEqual({ courseId: 'fuji', runId: 'a' })
  })
  it('指定が無い・無効なときは、最初のコースと、既定のAI', () => {
    expect(resolveSelection(new URLSearchParams(''), catalog)).toEqual({ courseId: 'oval', runId: 'b' })
    expect(resolveSelection(new URLSearchParams('course=x&model=y'), catalog)).toEqual({ courseId: 'oval', runId: 'b' })
  })
})
