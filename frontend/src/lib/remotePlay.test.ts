import { describe, expect, it } from 'vitest'
import { prepareTrack } from './play'
import {
  buildRemotePlayData, createRemotePlayState, defaultRemotePlayRules, isOnRoad,
  remotePlayFileName, serializeRemotePlayData, stepRemotePlay,
} from './remotePlay'
import type { Course } from './types'

// 横200・縦100の長方形のコース（反時計回り）。道幅20（play.test.ts と同じ）
const course: Course = { id: 'box', label: '箱', width: 20, length: 600, min_radius_ratio: 1, centerline: [[0, 0], [200, 0], [200, 100], [0, 100]] }
const track = prepareTrack(course)

describe('リモコン遊びのデータ（#290）', () => {
  it('コースの形と、スピン・光るの指示を、設定ファイルの形にまとめる', () => {
    const data = buildRemotePlayData(course)
    expect(data.format).toBe('toio-remote-play')
    expect(data.version).toBe(1)
    expect(data.course).toEqual({ id: 'box', label: '箱', width: 20, length: 600, centerline: course.centerline })
    expect(data.course.centerline).not.toBe(course.centerline) // 写し（元の変更に引きずられない）
    expect(data.rules).toEqual([
      { when: 'on-road', action: 'lamp', color: { r: 0, g: 0, b: 255 } },
      { when: 'off-road-enter', action: 'spin', turns: 1, durationMs: 1500, motor: { left: 1, right: -1 } },
    ])
    expect(data.control).toEqual({ buttons: ['forward', 'back', 'left', 'right'], motorRange: [-1, 1] })
  })

  it('ファイル名はコースid入りで、中身は読めるJSON（末尾に改行）', () => {
    expect(remotePlayFileName(course)).toBe('toio-remote-play-box.json')
    expect(remotePlayFileName({ ...course, id: 'a/b c' })).toBe('toio-remote-play-a-b-c.json')
    const text = serializeRemotePlayData(buildRemotePlayData(course))
    expect(text.endsWith('\n')).toBe(true)
    expect(JSON.parse(text)).toEqual(buildRemotePlayData(course))
  })

  it('既定のルールは、呼ぶたびに新しいもの（書き換えても、次に影響しない）', () => {
    const rules = defaultRemotePlayRules()
    ;(rules[0] as { color: { b: number } }).color.b = 0
    expect(defaultRemotePlayRules()[0]).toMatchObject({ color: { b: 255 } })
  })
})

describe('道路上かの判定と指示（シミュレーターで確かめる。#290）', () => {
  it('中心線までの距離が、道幅の半分以内なら道路上（境界も道路上）', () => {
    expect(isOnRoad(track, 100, 0)).toBe(true) // 中心線上
    expect(isOnRoad(track, 100, 10)).toBe(true) // 道の端（半分ちょうど）
    expect(isOnRoad(track, 100, 11)).toBe(false) // コースアウト
    expect(isOnRoad(track, 100, 50)).toBe(false) // コースの内側の、道路でない所
  })

  it('道路上は青く光り、コースアウトした瞬間だけスピンし、戻ればまた光る', () => {
    const s = createRemotePlayState()
    expect(stepRemotePlay(s, track, 100, 0)).toMatchObject({ onRoad: true, lamp: { r: 0, g: 0, b: 255 }, spin: null })
    const out = stepRemotePlay(s, track, 100, 30)
    expect(out.onRoad).toBe(false)
    expect(out.lamp).toBeNull()
    expect(out.spin).toMatchObject({ action: 'spin', turns: 1, motor: { left: 1, right: -1 } })
    // 外にいる間は、スピンを繰り返さない
    expect(stepRemotePlay(s, track, 100, 40).spin).toBeNull()
    // 道路へ戻れば、また青く光る。次のコースアウトで、またスピンする
    expect(stepRemotePlay(s, track, 100, 0)).toMatchObject({ onRoad: true, lamp: { b: 255 }, spin: null })
    expect(stepRemotePlay(s, track, 100, -30).spin).not.toBeNull()
  })

  it('最初から道路の外なら、スピンはしない（出た瞬間ではない）', () => {
    const s = createRemotePlayState()
    expect(stepRemotePlay(s, track, 100, 50)).toMatchObject({ onRoad: false, lamp: null, spin: null })
  })
})
