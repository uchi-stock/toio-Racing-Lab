import { describe, expect, it } from 'vitest'
import { actionLabel, baselineFor, courseConditionText, durationText, kindLabel, resumeLabel, rewardRows, slowdown, sortTable, nextSort, parseSort, sortQuery, DEFAULT_SORT } from './runs'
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

describe('sortTable（見出しでの並べ替え。#236）', () => {
  const lap = (id: string, fuji: number | null, total: number | null, over: Partial<Run> = {}) =>
    mk(id, { total, ...over, summary: { completed: total == null ? 1 : 3, courses: 3, total_time: total, lap_times: { fuji } } } as never)
  const a = lap('a', 9, 30), b = lap('b', 12, 20), c = lap('c', null, 5), d = lap('d', 7, null)
  it('合計: 速い順（昇順）。全コースを完走していないものは、末尾。降順でも末尾', () => {
    expect(sortTable([a, b, c, d], { col: 'total', dir: 'asc' }).map((r) => r.id)).toEqual(['c', 'b', 'a', 'd'])
    expect(sortTable([a, b, c, d], { col: 'total', dir: 'desc' }).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('コースのタイム: 昇順・降順のどちらでも、タイムが無いものは、末尾', () => {
    expect(sortTable([a, b, c, d], { col: 'fuji', dir: 'asc' }).map((r) => r.id)).toEqual(['d', 'a', 'b', 'c'])
    expect(sortTable([a, b, c, d], { col: 'fuji', dir: 'desc' }).map((r) => r.id)).toEqual(['b', 'a', 'd', 'c'])
  })
  it('モデル（名前）: 昇順・降順。元の配列は変えない', () => {
    const list = [b, a, d]
    expect(sortTable(list, { col: 'name', dir: 'asc' }).map((r) => r.id)).toEqual(['a', 'b', 'd'])
    expect(sortTable(list, { col: 'name', dir: 'desc' }).map((r) => r.id)).toEqual(['d', 'b', 'a'])
    expect(list.map((r) => r.id)).toEqual(['b', 'a', 'd'])
  })
  it('同じ値は、新しい順', () => {
    const o = lap('o', 9, 10, { created: '2026-12-20T00:00:00+00:00' }), n = lap('n', 9, 10, { created: '2026-12-22T09:00:00+00:00' })
    expect(sortTable([o, n], { col: 'fuji', dir: 'asc' }).map((r) => r.id)).toEqual(['n', 'o'])
  })
  it('日時: 最新順（降順）・古い順（昇順）で並べ替えられる（#341）', () => {
    const o = lap('o', 9, 10, { created: '2026-12-20T00:00:00+00:00' }), n = lap('n', 9, 10, { created: '2026-12-22T09:00:00+00:00' })
    expect(sortTable([o, n], { col: 'created', dir: 'desc' }).map((r) => r.id)).toEqual(['n', 'o'])
    expect(sortTable([o, n], { col: 'created', dir: 'asc' }).map((r) => r.id)).toEqual(['o', 'n'])
  })
  it('日時が空の結果は、日時の並べ替えで、どちらの向きでも、末尾（#374）', () => {
    const o = lap('o', 9, 10, { created: '2026-12-20T00:00:00+00:00' }), n = lap('n', 9, 10, { created: '2026-12-22T09:00:00+00:00' })
    const e = lap('e', 9, 10, { created: '' })
    expect(sortTable([e, o, n], { col: 'created', dir: 'desc' }).map((r) => r.id)).toEqual(['n', 'o', 'e'])
    expect(sortTable([e, o, n], { col: 'created', dir: 'asc' }).map((r) => r.id)).toEqual(['o', 'n', 'e'])
  })
  it('nextSort: 同じ列は向きを逆に。違う列は、その列の昇順。日時は最新順から（#341）', () => {
    expect(nextSort({ col: 'total', dir: 'asc' }, 'total')).toEqual({ col: 'total', dir: 'desc' })
    expect(nextSort({ col: 'total', dir: 'desc' }, 'total')).toEqual({ col: 'total', dir: 'asc' })
    expect(nextSort({ col: 'total', dir: 'desc' }, 'fuji')).toEqual({ col: 'fuji', dir: 'asc' })
    expect(nextSort({ col: 'total', dir: 'asc' }, 'created')).toEqual({ col: 'created', dir: 'desc' })
  })
  it('アドレス: 読み取り（無効な列・向きは既定）と、書き出し（既定のときは何も足さない）', () => {
    const p = (q: string) => new URLSearchParams(q)
    expect(parseSort(p('sort=fuji&dir=desc'), ['oval', 'fuji'])).toEqual({ col: 'fuji', dir: 'desc' })
    expect(parseSort(p('sort=name'), ['fuji'])).toEqual({ col: 'name', dir: 'asc' })
    expect(parseSort(p('sort=created&dir=desc'), ['fuji'])).toEqual({ col: 'created', dir: 'desc' })
    expect(parseSort(p('sort=zzz&dir=desc'), ['fuji'])).toEqual(DEFAULT_SORT)
    expect(parseSort(p(''), ['fuji'])).toEqual(DEFAULT_SORT)
    expect(sortQuery(DEFAULT_SORT)).toBe('')
    expect(sortQuery({ col: 'fuji', dir: 'desc' })).toBe('&sort=fuji&dir=desc')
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
    expect(resumeLabel(mk('m', { resume_from: '/work/models5/ppo-x-200k/model.zip' }), [src])).toBe('元のモデル')
    expect(resumeLabel(mk('m', { resume_from: '/work/models5/unknown/model.zip' }), [src])).toBe('unknown')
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
    expect(kindLabel(run('ppo'))).toBe('AI')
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

describe('先読み方式（#287）', () => {
  it('操作の名前が、方式ごとに出る。知らない・無いものは、連続値', () => {
    expect(actionLabel(mk('a', { action_mode: 'discrete' }))).toBe('選択式')
    expect(actionLabel(mk('b', { action_mode: 'lookahead' }))).toBe('先読み距離を学習')
    expect(actionLabel(mk('c', { action_mode: 'lookahead_speed' }))).toBe('先読み距離と目標速度を学習')
    expect(actionLabel(mk('d', { action_mode: 'continuous' }))).toBe('連続値')
    expect(actionLabel(mk('e', { action_mode: undefined }))).toBe('連続値')
  })

  it('比べる基準は、同じ先読み方式の基準を選ぶ（連続値の基準と、取り違えない）', () => {
    const base = (id: string, mode: string) => mk(id, { kind: 'pure_pursuit', action_mode: mode as Run['action_mode'] })
    const runs = [base('pp', 'continuous'), base('pp-la', 'lookahead'), base('pp-las', 'lookahead_speed')]
    expect(baselineFor(mk('x', { action_mode: 'lookahead_speed' }), runs)?.id).toBe('pp-las')
    expect(baselineFor(mk('y', { action_mode: 'lookahead' }), runs)?.id).toBe('pp-la')
    expect(baselineFor(mk('z', { action_mode: 'continuous' }), runs)?.id).toBe('pp')
  })

  it('規則の修正を学習する操作（残差）の基準は、規則そのもの（先読み距離と目標速度を規則で決める基準）', () => {
    const base = (id: string, mode: string) => mk(id, { kind: 'pure_pursuit', action_mode: mode as Run['action_mode'] })
    const runs = [base('pp', 'continuous'), base('pp-las', 'lookahead_speed')]
    expect(baselineFor(mk('r', { action_mode: 'lookahead_speed_residual' }), runs)?.id).toBe('pp-las')
    expect(actionLabel(mk('r', { action_mode: 'lookahead_speed_residual' }))).toBe('規則の修正を学習')
  })
})
