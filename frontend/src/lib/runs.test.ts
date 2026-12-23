import { describe, expect, it } from 'vitest'
import { baselineFor, courseConditionText, durationText, kindLabel, resumeLabel, rewardRows, slowdown, sortRuns } from './runs'
import type { Run } from './types'

const mk = (id: string, over: Partial<Run> & { total?: number | null; done?: number } = {}): Run => {
  const { total = 10, done = 3, ...rest } = over
  return { id, name: id, kind: 'ppo', created: '2026-12-22T00:00:00+00:00', action_mode: 'discrete',
    summary: { completed: done, courses: 3, total_time: total }, ...rest } as Run
}

describe('rewardRows', () => {
  it('初期値と違う重みを、変更ありにする', () => {
    const rows = rewardRows({ speed: 0.3, progress: 1.0 })
    expect(rows.find((r) => r.key === 'speed')).toMatchObject({ value: 0.3, initial: 0.1, changed: true })
    expect(rows.find((r) => r.key === 'progress')?.changed).toBe(false)
  })
  it('項目が無い古い結果は、時間の減点と旋回の減点を0として読む（変更あり）。ほかは初期値', () => {
    const rows = rewardRows({ progress: 1.0 })
    expect(rows.find((r) => r.key === 'time_cost')).toMatchObject({ value: 0, changed: true })
    expect(rows.find((r) => r.key === 'lateral')).toMatchObject({ value: 0.5, changed: false })
  })
})

describe('sortRuns', () => {
  const a = mk('a', { total: 30 }), b = mk('b', { total: 20 }), c = mk('c', { total: 5, done: 2 })
  it('合計が速い順。全コースを完走していないものは、後ろ', () => {
    expect(sortRuns([a, b, c], 'total').map((r) => r.id)).toEqual(['b', 'a', 'c'])
  })
  it('同条件の検証が速い順。検証が無いものは、後ろ', () => {
    const x = mk('x', { validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9 }, same: { completion_rate: 1, mean_lap_time: 25 } } })
    const y = mk('y', { validation: { episodes: 20, wide: { completion_rate: 1, mean_lap_time: 9 }, same: { completion_rate: 1, mean_lap_time: 20 } } })
    expect(sortRuns([a, x, y], 'same').map((r) => r.id)).toEqual(['y', 'x', 'a'])
  })
  it('新しい順。元の配列は変えない', () => {
    const o = mk('o', { created: '2026-12-20T00:00:00+00:00' }), n = mk('n', { created: '2026-12-22T09:00:00+00:00' })
    const list = [o, n]
    expect(sortRuns(list, 'newest').map((r) => r.id)).toEqual(['n', 'o'])
    expect(list.map((r) => r.id)).toEqual(['o', 'n'])
  })
})

describe('基準との比較', () => {
  const pp = mk('pp', { kind: 'pure_pursuit', total: 18 }), ppc = mk('ppc', { kind: 'pure_pursuit', action_mode: 'continuous', total: 12 })
  it('同じ操作方式の基準を選ぶ', () => {
    expect(baselineFor(mk('m'), [ppc, pp])?.id).toBe('pp')
    expect(baselineFor(mk('m', { action_mode: undefined }), [pp, ppc])?.id).toBe('ppc')
  })
  it('何倍かを出す。完走していない・基準自身は、出さない', () => {
    expect(slowdown(mk('m', { total: 36 }), pp)).toBeCloseTo(2)
    expect(slowdown(mk('m', { total: 36, done: 2 }), pp)).toBeNull()
    expect(slowdown(pp, pp)).toBeNull()
    expect(slowdown(mk('m'), undefined)).toBeNull()
  })
})

describe('表示の文', () => {
  it('コースの条件', () => {
    expect(courseConditionText({ shape: 'fuji_like', width: [12, 20], fit_a4: true, min_radius_ratio: 0.4 })).toBe('富士風、道幅 12〜20、曲がりの下限 0.4、A4に収める')
    expect(courseConditionText(undefined)).toBe('（記録なし）')
    expect(courseConditionText('固定コース')).toBe('固定コース')
  })
  it('続きの元は、保存先の名前から、結果の名前を探す', () => {
    const src = mk('20261222-ppo-x-200k', { name: '元のモデル' })
    expect(resumeLabel(mk('m', { resume_from: '/tmp/work/models5/ppo-x-200k/model.zip' }), [src])).toBe('元のモデル')
    expect(resumeLabel(mk('m', { resume_from: '/tmp/work/models5/unknown/model.zip' }), [src])).toBe('unknown')
    expect(resumeLabel(mk('m'), [src])).toBe('新規（ゼロから）')
  })
  it('学習にかかった時間', () => {
    expect(durationText(172.8)).toBe('2分53秒')
    expect(durationText(40)).toBe('40秒')
    expect(durationText(undefined)).toBe('（記録なし）')
  })
})

describe('結果の種別（第三の種別: 先読み調整。#171）', () => {
  const run = (kind: string) => ({ id: 'x', name: 'x', kind, created: '', summary: { completed: 0, total_time: null } }) as Run

  it('3つの種別に、表示名がある。知らない種別は、そのまま出す', () => {
    expect(kindLabel(run('ppo'))).toBe('AI（学習）')
    expect(kindLabel(run('pure_pursuit'))).toBe('基準')
    expect(kindLabel(run('adaptive_pure_pursuit'))).toBe('先読み調整')
    expect(kindLabel(run('other'))).toBe('other')
  })

  it('先読み調整は、同じ操作方式の基準と比べる（基準そのものは、比べない）', () => {
    const mk = (id: string, kind: string, total: number | null, extra = {}) =>
      ({ id, name: id, kind, created: '', action_mode: 'continuous', summary: { completed: 3, courses: 3, total_time: total, lap_times: { a: 1 } }, ...extra }) as Run
    const base = mk('pp', 'pure_pursuit', 10)
    const ad = mk('ad', 'adaptive_pure_pursuit', 11)
    expect(baselineFor(ad, [base, ad])?.id).toBe('pp')
    expect(slowdown(ad, base)).toBeCloseTo(1.1)
    expect(slowdown(base, base)).toBeNull()
  })
})
