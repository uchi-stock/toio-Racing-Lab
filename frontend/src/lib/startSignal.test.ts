import { describe, expect, it, vi } from 'vitest'
import { playStartTone, startSignal, startTone } from './startSignal'

describe('startSignal（スタートシグナル。#608）', () => {
  it('カウントで赤いランプが順に点灯し、GO!で緑になる', () => {
    expect(startSignal('3')).toEqual({ lit: 1, go: false, label: 'スタートまで3秒' })
    expect(startSignal('2')).toEqual({ lit: 2, go: false, label: 'スタートまで2秒' })
    expect(startSignal('1')).toEqual({ lit: 3, go: false, label: 'スタートまで1秒' })
    expect(startSignal('GO!')).toEqual({ lit: 3, go: true, label: 'スタート' })
  })

  it('カウント以外ではシグナルも音も出さない', () => {
    for (const banner of ['', 'ゴール!', 'コースアウト 1/3', '0', '4']) {
      expect(startSignal(banner)).toBeNull()
      expect(startTone(banner)).toBeNull()
    }
  })

  it('カウントは短い低い音、GO!は長い高い音', () => {
    expect(startTone('3')).toEqual({ frequency: 440, seconds: 0.12 })
    expect(startTone('1')).toEqual({ frequency: 440, seconds: 0.12 })
    expect(startTone('GO!')).toEqual({ frequency: 880, seconds: 0.35 })
  })

  it('音が出せない環境でも例外を出さない', () => {
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio') } })
    expect(() => playStartTone('3')).not.toThrow()
    vi.unstubAllGlobals()
  })
})
