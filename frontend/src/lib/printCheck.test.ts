import { describe, expect, it } from 'vitest'
import { ANGLE_TOLERANCE_DEG, POSITION_TOLERANCE_MM, angleDiff, compareToMark, startMark } from './printCheck'

describe('startMark（スタート位置の期待座標）', () => {
  it('東向き（右）に始まるコース: yは反転（500−y）、向きは0°', () => {
    expect(startMark([[250, 250], [260, 250]])).toEqual({ x: 250, y: 250, angle: 0 })
    expect(startMark([[200, 300], [210, 300]])).toEqual({ x: 200, y: 200, angle: 0 })
  })
  it('向きは、toioの向きにする（符号が逆）。シミュレーターの上（y+）は、マットの上（y−）で、270°', () => {
    expect(startMark([[250, 250], [250, 260]]).angle).toBe(270)
    expect(startMark([[250, 250], [250, 240]]).angle).toBe(90) // 下向き
    expect(startMark([[250, 250], [240, 250]]).angle).toBe(180) // 左向き
  })
})

describe('angleDiff（向きの差）', () => {
  it('-180〜180に直す。0と360をまたいでも、近い差になる', () => {
    expect(angleDiff(10, 350)).toBe(20)
    expect(angleDiff(350, 10)).toBe(-20)
    expect(angleDiff(90, 90)).toBe(0)
    expect(Math.abs(angleDiff(180, 0))).toBe(180)
  })
})

describe('compareToMark（期待する座標との比較）', () => {
  const mark = { x: 250, y: 250, angle: 0 }
  it('許容の中（位置10mm以内・向き20°以内）は、合っている', () => {
    const c = compareToMark(mark, { x: 255, y: 250, angle: 10 }) // 5ユニット＝6.9mm
    expect(c.distanceMm).toBeCloseTo(6.9, 1)
    expect(c.positionOk && c.angleOk).toBe(true)
    expect(POSITION_TOLERANCE_MM).toBe(10)
    expect(ANGLE_TOLERANCE_DEG).toBe(20)
  })
  it('位置が離れる・向きが違うと、ずれている', () => {
    expect(compareToMark(mark, { x: 260, y: 250, angle: 0 }).positionOk).toBe(false) // 13.8mm
    const c = compareToMark(mark, { x: 250, y: 250, angle: 350 })
    expect(c.positionOk).toBe(true)
    expect(c.angleDiffDeg).toBe(-10)
    expect(compareToMark(mark, { x: 250, y: 250, angle: 180 }).angleOk).toBe(false)
  })
})
