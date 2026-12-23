import { describe, expect, it } from 'vitest'
import { LIGHT_COLORS, lightAt, paintUrban, statusAt, type UrbanData } from './urban'

// 道の長さ290・停止線160・目的地270・車体23。5フレーム: 赤で走る→赤で止まって待つ→青で発進→通過→到着
const DATA: UrbanData = {
  version: 'u1', seed: 0,
  road: { length: 290, width: 36, stop_line: 160, goal: 270, start_x: 20, speed_ratio: 0.3, body: 23, signal: { green: 4, yellow: 1, red: 4, offset: 5 } },
  summary: { time: 5.7, free_time: 3.3, wait: 0.6, delay: 2.4, violations: 0, off_road: 0, completed: true },
  run: {
    dt: 0.04,
    frames: [[100, 0, 0], [130, 0, 0], [130, 0, 0], [140, 0, 0], [180, 0, 0], [271, 0, 0]],
    signal: 'RRRGGG',
  },
}

describe('lightAt', () => {
  it('フレームごとの信号の色を返す。範囲の外は青', () => {
    expect([0, 3, 5].map((i) => lightAt(DATA, i))).toEqual(['R', 'G', 'G'])
    expect(lightAt(DATA, 99)).toBe('G')
  })
})

describe('statusAt', () => {
  it('赤で、動いていれば「減速」、止まっていれば「待っています」', () => {
    expect(statusAt(DATA, 1)).toBe('赤信号。停止線の手前で減速しています')
    expect(statusAt(DATA, 2)).toBe('赤信号。停止線の手前で待っています')
  })
  it('青なら「進んでいます」。停止線を越えたら「通過」。最後は「着きました」', () => {
    expect(statusAt(DATA, 3)).toBe('青信号。進んでいます')
    expect(statusAt(DATA, 4)).toBe('信号を通過しました。目的地へ進んでいます')
    expect(statusAt(DATA, 5)).toBe('目的地に着きました')
  })
})

describe('paintUrban', () => {
  const run = (fi: number) => {
    const fills: string[] = []
    const ctx = new Proxy({}, {
      get: (_t, p) => (p === 'fillStyle' ? fills[fills.length - 1] : () => {}),
      set: (_t, p, v) => {
        if (p === 'fillStyle') fills.push(String(v))
        return true
      },
    }) as unknown as CanvasRenderingContext2D
    paintUrban(ctx, DATA, fi, 620, 180)
    return fills
  }
  it('信号の色の、点いているランプだけを、色つきで描く', () => {
    const red = run(0)
    expect(red).toContain(LIGHT_COLORS.R)
    expect(red).not.toContain(LIGHT_COLORS.G)
    const green = run(3)
    expect(green).toContain(LIGHT_COLORS.G)
    expect(green).not.toContain(LIGHT_COLORS.R)
  })
})
