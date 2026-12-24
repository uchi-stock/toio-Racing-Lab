import { describe, expect, it } from 'vitest'
import { formatJst, formatJstShort } from './format'

describe('formatJst', () => {
  it('UTCの時刻に、9時間を足して、日本時間で表す', () => {
    expect(formatJst('2026-12-22T01:35:50+00:00')).toBe('2026-12-22 10:35:50 (JST)')
  })
  it('日付をまたぐときも、正しい', () => {
    expect(formatJst('2026-12-31T20:00:00+00:00')).toBe('2027-01-01 05:00:00 (JST)')
  })
  it('小数の秒がついていても、読める（Pythonの書き出し形式）', () => {
    expect(formatJst('2026-12-22T01:35:50.123456+00:00')).toBe('2026-12-22 10:35:50 (JST)')
  })
  it('日本時間でオフセットが書かれていても、同じ時刻になる', () => {
    expect(formatJst('2026-12-22T10:35:50+09:00')).toBe('2026-12-22 10:35:50 (JST)')
  })
  it('秒を省ける', () => {
    expect(formatJst('2026-12-22T01:35:50+00:00', false)).toBe('2026-12-22 10:35 (JST)')
  })
  it('読めない値は、そのまま返す', () => {
    expect(formatJst('不明')).toBe('不明')
  })
  it('短い日時は、月-日 時:分（日本時間）。読めない値は、そのまま（#341）', () => {
    expect(formatJstShort('2026-12-22T01:35:50+00:00')).toBe('12-22 10:35')
    expect(formatJstShort('不明')).toBe('不明')
    expect(formatJstShort('')).toBe('—') // 日時が空（#374）
  })
})
