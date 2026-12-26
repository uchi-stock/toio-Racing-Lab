import { describe, expect, it } from 'vitest'
import { bestTimes, courseHeaderLines, formatTime, shortCourseLabel } from './results'

describe('タイム表の部品', () => {
  it('未完走は、「未完走」と出す。完走は、小数2桁', () => {
    expect(formatTime(null)).toBe('未完走')
    expect(formatTime(undefined)).toBe('未完走')
    expect(formatTime(4.6)).toBe('4.60')
  })

  it('コース名を、易・標・難に縮める', () => {
    expect(shortCourseLabel('易しい')).toBe('易')
    expect(shortCourseLabel('標準A')).toBe('標A')
    expect(shortCourseLabel('難しい')).toBe('難')
    expect(shortCourseLabel('富士スピードウェイ')).toBe('富士スピードウェイ')
  })

  it('走行履歴の見出しは、コース名に改行を入れて幅を抑える（#448）', () => {
    expect(courseHeaderLines('富士スピードウェイ')).toEqual(['富士', 'スピードウェイ'])
    expect(courseHeaderLines('鈴鹿サーキット')).toEqual(['鈴鹿', 'サーキット'])
    expect(courseHeaderLines('鈴鹿南コース')).toEqual(['鈴鹿', '南コース'])
    expect(courseHeaderLines('筑波サーキット')).toEqual(['筑波', 'サーキット'])
    expect(courseHeaderLines('オーバル')).toEqual(['オーバル'])
  })

  it('コースごとの、いちばん速いタイムを選ぶ。完走が無いコースは null', () => {
    const runs = [
      { summary: { lap_times: { a: 5, b: null } } },
      { summary: { lap_times: { a: 4, b: null } } },
      { summary: {} },
    ]
    expect(bestTimes(['a', 'b'], runs)).toEqual({ a: 4, b: null })
  })
})
