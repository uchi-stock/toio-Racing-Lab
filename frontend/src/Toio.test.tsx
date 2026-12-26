import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Toio from './Toio'
import type { BleTransport } from './lib/toio'

const bytes = (...b: number[]) => new DataView(new Uint8Array(b).buffer)
const POSITION = bytes(0x01, 0xc5, 0x02, 0x7f, 0x01, 0x32, 0x01, 0xbc, 0x02, 0x82, 0x01, 0x32, 0x01) // x709 y383 306° / センサー 700,386

function fake(opts: { failWith?: Error } = {}) {
  let notify: (d: DataView) => void = () => {}
  let battery: (d: DataView) => void = () => {}
  let gone: () => void = () => {}
  const t = {
    connect: vi.fn(async () => { if (opts.failWith) throw opts.failWith }),
    disconnect: vi.fn(),
    onNotify: (cb: (d: DataView) => void) => { notify = cb },
    onBattery: (cb: (d: DataView) => void) => { battery = cb },
    onDisconnect: (cb: () => void) => { gone = cb },
    writeMotor: vi.fn(async () => {}),
    deviceName: () => 'toio-ABC',
  } satisfies BleTransport
  return {
    t, emit: (d: DataView) => act(() => notify(d)),
    emitBattery: (d: DataView) => act(() => battery(d)), drop: () => act(() => gone()),
  }
}

const text = (c: HTMLElement, sel: string) => c.querySelector(sel)?.textContent ?? ''
const click = async (c: HTMLElement, sel: string) => { await act(async () => { fireEvent.click(c.querySelector(sel) as HTMLElement) }) }

beforeEach(() => { history.replaceState(null, '', '/toio.html') })
afterEach(() => { cleanup(); vi.useRealTimers() })

const posBytes = (x: number, y: number, angle: number) =>
  bytes(0x01, x & 255, x >> 8, y & 255, y >> 8, angle & 255, angle >> 8, x & 255, x >> 8, y & 255, y >> 8, angle & 255, angle >> 8)

describe('印刷物で確かめる（#173）', () => {
  beforeEach(() => {
    const course = (id: string, label: string, y: number) => ({ id, label, width: 30, length: 100, min_radius_ratio: 1, centerline: [[250, y], [260, y], [270, y]] })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.includes('benchmark_v9') ? { courses: [course('a', 'コースA', 250), course('b', 'コースB', 300)], vehicle: { body: 23, wheel_base: 19, max_speed: 250 } } : { runs: [] }
      return { ok: true, json: async () => body }
    }))
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('スタート位置の期待座標を出す。コースを選ぶと、変わる（yは反転、向きは0°）', async () => {
    const { container } = render(<Toio transport={null} />)
    await waitFor(() => expect(text(container, '#toio-expect')).toBe('x 250・y 250・向き 0°'))
    expect(text(container, '#toio-expect-mm')).toContain('横 210mm') // (250−98)×1.38
    expect(text(container, '#toio-check-hint')).toContain('接続して')
    await click(container, '#toio-check-courses button[data-id="b"]')
    expect(text(container, '#toio-expect')).toBe('x 250・y 200・向き 0°') // 500−300
  })

  it('アドレスに版があれば、その版のコースを出す（印刷した教習所を、v7の情報の画面から確かめられる。#339）', async () => {
    history.replaceState(null, '', '/toio.html?v=v7')
    render(<Toio transport={null} />)
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/benchmark_v7.json?build=')))
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith(expect.stringContaining('results/benchmark_v9.json?build='))
  })

  it('期待する座標の近くで読むと「合っています」。離れると「ずれています」と、差を出す', async () => {
    const { t, emit } = fake()
    const { container } = render(<Toio transport={t} />)
    await waitFor(() => expect(container.querySelector('#toio-expect')).not.toBeNull())
    await click(container, '#toio-connect')
    emit(posBytes(253, 250, 5)) // 3ユニット＝4.1mm・向き+5°
    expect(text(container, '#toio-diff')).toBe('4.1mm')
    expect(text(container, '#toio-angle-diff')).toBe('+5°')
    expect(text(container, '#toio-verdict')).toContain('合っています')
    emit(posBytes(300, 250, 0)) // 50ユニット＝69mm
    expect(text(container, '#toio-diff')).toBe('69.0mm')
    expect(text(container, '#toio-verdict')).toContain('ずれています')
  })

  it('アドレスのコースを引き継いで初期選択にし、判定バナーに対象コース名が出る（#491）', async () => {
    history.replaceState(null, '', '/toio.html?v=v9&course=b')
    const { container } = render(<Toio transport={null} />)
    await waitFor(() => expect(text(container, '#toio-expect')).toBe('x 250・y 200・向き 0°')) // 先頭(a)ではなくb
    expect((container.querySelector('#toio-check-courses button[data-id="b"]') as HTMLElement).getAttribute('aria-pressed')).toBe('true')
    expect(text(container, '#toio-check-hint')).toContain('対象: コースB')
    // バナーはコースボタンより上にある
    const banner = container.querySelector('#toio-check-hint') as HTMLElement
    expect(banner.compareDocumentPosition(container.querySelector('#toio-check-courses') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await click(container, '#toio-check-courses button[data-id="a"]') // 選び直すとアドレスにも残る
    expect(location.search).toContain('course=a')
    expect(text(container, '#toio-check-hint')).toContain('対象: コースA')
  })

  it('アドレスのコースがその版に無ければ、先頭のコースにする（#491）', async () => {
    history.replaceState(null, '', '/toio.html?v=v9&course=nope')
    const { container } = render(<Toio transport={null} />)
    await waitFor(() => expect(text(container, '#toio-expect')).toBe('x 250・y 250・向き 0°'))
    expect(text(container, '#toio-check-hint')).toContain('対象: コースA')
  })

  it('判定バナーに、対象コース名と位置差・向き差と目安が大きく出る（#491）', async () => {
    history.replaceState(null, '', '/toio.html?v=v9&course=b')
    const { t, emit } = fake()
    const { container } = render(<Toio transport={t} />)
    await waitFor(() => expect(container.querySelector('#toio-expect')).not.toBeNull())
    await click(container, '#toio-connect')
    emit(posBytes(253, 200, 5)) // コースBの期待座標(250,200)の近く
    const verdict = container.querySelector('#toio-verdict') as HTMLElement
    expect(verdict.classList.contains('verdict-banner')).toBe(true)
    expect(verdict.classList.contains('ok')).toBe(true)
    expect(verdict.textContent).toContain('合っています')
    expect(verdict.textContent).toContain('対象: コースB')
    expect(verdict.textContent).toContain('位置差 4.1mm')
    expect(verdict.textContent).toContain('向き差 +5°')
    expect(verdict.textContent).toContain('目安')
    emit(posBytes(300, 200, 0))
    expect((container.querySelector('#toio-verdict') as HTMLElement).classList.contains('ng')).toBe(true)
    expect(text(container, '#toio-verdict')).toContain('ずれています')
  })

  it('コースを読み込めなくても、画面は動く（案内を出し、例外にしない）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })))
    const { container } = render(<Toio transport={null} />)
    await waitFor(() => expect(text(container, '#toio-check-error')).toContain('読み込めませんでした'))
    expect(container.querySelector('#toio-expect')).toBeNull()
  })
})

describe('toioとの接続（確認用の画面）', () => {
  it('Web Bluetoothが無い環境（iOS Safari・jsdom）は、接続できない旨とBluefyの案内を出す。接続は押せず、例外も出ない', () => {
    const { container } = render(<Toio />) // navigator.bluetooth が無い
    expect(text(container, '#toio-unsupported')).toContain('toioに接続できません')
    expect(text(container, '#toio-unsupported')).toContain('Bluefy')
    expect(text(container, '#toio-link')).toContain('使えません')
    expect((container.querySelector('#toio-connect') as HTMLButtonElement).disabled).toBe(true)
    expect((container.querySelector('#toio-disconnect') as HTMLButtonElement).disabled).toBe(true)
    expect(container.querySelector('#toio-pose')).toBeNull()
    // #481: 状態は大きく上に、URLコピーと移行手順をその場に出す
    expect(container.querySelector('#toio-status-hero #toio-link')).not.toBeNull()
    expect(text(container, '#toio-copy-url')).toBe('このページのURLをコピー')
    expect(text(container, '#toio-unsupported')).toContain('Bluefyを開く')
    expect(text(container, '#toio-unsupported')).toContain('URLを貼って開き')
    expect(text(container, '#toio-url')).toContain('/toio.html')
  })

  it('非対応時は、URLをコピーでき、コピーした旨を出す（#481）', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      const { container } = render(<Toio />)
      await click(container, '#toio-copy-url')
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/toio.html'))
      await waitFor(() => expect(text(container, '#toio-copied')).toContain('コピーしました'))
    } finally {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    }
  })

  it('ログイン不要で、位置情報を外へ送らない旨を出す。ログインの入口（ログイン前）の下に、画面がある', () => {
    const { container } = render(<Toio transport={null} />)
    expect(text(container, '#toio-privacy')).toContain('外へは送りません')
    expect(container.querySelector('#login-required')).toBeNull()
  })

  it('接続すると、接続の状態と、位置の読み取りの状態を、別々に出す。位置の通知で、座標・変換・頻度が出る', async () => {
    const { t, emit } = fake()
    const { container } = render(<Toio transport={t} />)
    expect(text(container, '#toio-link')).toBe('未接続')
    expect(container.querySelector('#toio-unsupported')).toBeNull()
    await click(container, '#toio-connect')
    expect(text(container, '#toio-link')).toBe('接続しています')
    expect(text(container, '#toio-id')).toBe('まだ読めていません') // 接続できても、位置は、まだ
    expect((container.querySelector('#toio-connect') as HTMLButtonElement).disabled).toBe(true)
    expect((container.querySelector('#toio-disconnect') as HTMLButtonElement).disabled).toBe(false)
    emit(POSITION)
    expect(text(container, '#toio-id')).toBe('位置を読めています')
    expect(text(container, '#toio-pose')).toBe('x 709・y 383・角度 306°')
    expect(text(container, '#toio-sensor')).toBe('x 700・y 386・角度 306°')
    expect(text(container, '#toio-sim')).toBe('x 709・y 117・角度 54°') // y は反転（500−383）。角度は符号が逆（-306°）で、-180〜180°に直して 54°
    expect(text(container, '#toio-mm')).toContain('横 843mm') // (709−98)×1.38
    expect(text(container, '#toio-age')).toContain('秒前')
  })

  it('マットから外れると「読めていません」。BLEは、接続のまま。最後の座標は、残る', async () => {
    const { t, emit } = fake()
    const { container } = render(<Toio transport={t} />)
    await click(container, '#toio-connect')
    emit(POSITION)
    emit(bytes(0x03))
    expect(text(container, '#toio-link')).toBe('接続しています')
    expect(text(container, '#toio-id')).toContain('読めていません（マットの外か、浮いています）')
    expect(text(container, '#toio-pose')).toContain('x 709')
  })

  it('位置の通知が止まると、案内を出す', async () => {
    vi.useFakeTimers()
    const { t, emit } = fake()
    const { container } = render(<Toio transport={t} />)
    await click(container, '#toio-connect')
    emit(POSITION)
    expect(container.querySelector('#toio-stale')).toBeNull()
    await act(async () => { vi.advanceTimersByTime(3000) })
    expect(text(container, '#toio-stale')).toContain('通知が止まっています')
    // #481: 警告は詳細一覧の下ではなく、状態表示の直下
    expect(container.querySelector('#toio-stale')?.previousElementSibling?.id).toBe('toio-status-hero')
    emit(POSITION) // 再開したら、消える
    await act(async () => { vi.advanceTimersByTime(500) })
    expect(container.querySelector('#toio-stale')).toBeNull()
  })

  it('切断を検出して、表示する。切断ボタンで、切る。もう一度、接続できる', async () => {
    const { t, drop } = fake()
    const { container } = render(<Toio transport={t} />)
    await click(container, '#toio-connect')
    drop()
    expect(text(container, '#toio-link')).toBe('切断されました')
    // #481: 切断時は確認項目と「もう一度接続する」を出す
    expect(text(container, '#toio-troubleshoot')).toContain('電源')
    expect(text(container, '#toio-troubleshoot')).toContain('Bluetooth')
    expect(text(container, '#toio-troubleshoot')).toContain('近く')
    expect(text(container, '#toio-troubleshoot')).toContain('マットの上')
    expect(text(container, '#toio-connect')).toBe('もう一度接続する')
    await click(container, '#toio-connect')
    expect(text(container, '#toio-link')).toBe('接続しています')
    await click(container, '#toio-disconnect')
    expect(t.disconnect).toHaveBeenCalledTimes(1)
    expect(text(container, '#toio-link')).toBe('切断されました')
  })

  it('接続に失敗したら、案内だけを出す（内部の情報は出さない）', async () => {
    const { t } = fake({ failWith: new Error('internal secret detail') })
    const { container } = render(<Toio transport={t} />)
    await click(container, '#toio-connect')
    await waitFor(() => expect(container.querySelector('#toio-error')).toBeTruthy())
    expect(text(container, '#toio-error')).toContain('toioに接続できませんでした')
    expect(container.textContent).not.toContain('internal secret detail')
    expect(text(container, '#toio-link')).toBe('接続できませんでした')
    // #481: エラー時は確認の順序と「もう一度接続する」を出し、押すと再試行する
    expect(text(container, '#toio-troubleshoot')).toContain('電源')
    expect(text(container, '#toio-troubleshoot')).toContain('Bluetooth')
    expect(text(container, '#toio-troubleshoot')).toContain('マットの上')
    expect(text(container, '#toio-connect')).toBe('もう一度接続する')
    await click(container, '#toio-connect')
    expect(t.connect).toHaveBeenCalledTimes(2)
  })

  it('機器名・電池・位置の有効性を出し、位置が読めているときだけ低速で操作できる（#40）', async () => {
    const { t, emit, emitBattery } = fake()
    const { container } = render(<Toio transport={t} />)
    await click(container, '#toio-connect')
    expect(text(container, '#toio-device')).toBe('toio-ABC')
    emitBattery(bytes(80))
    expect(text(container, '#toio-battery')).toBe('80%')
    expect(text(container, '#toio-valid')).toContain('まだ読めていません')
    expect((container.querySelector('#toio-motor-forward') as HTMLButtonElement).disabled).toBe(true)
    expect((container.querySelector('#toio-motor-stop') as HTMLButtonElement).disabled).toBe(false)
    emit(POSITION)
    expect(text(container, '#toio-valid')).toContain('有効')
    expect((container.querySelector('#toio-motor-forward') as HTMLButtonElement).disabled).toBe(false)
    await click(container, '#toio-motor-forward')
    expect(t.writeMotor).toHaveBeenCalledTimes(1)
    emit(bytes(0x03)) // マットの外: 無効表示になり、自動で停止を送る
    expect(text(container, '#toio-valid')).toContain('無効')
    expect((container.querySelector('#toio-motor-forward') as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect(t.writeMotor).toHaveBeenCalledTimes(2))
    await click(container, '#toio-motor-stop')
    expect(t.writeMotor).toHaveBeenCalledTimes(3)
  })

  it('画面を離れると（アンマウント）、接続を切る。接続していないなら、何もしない', async () => {
    const a = fake()
    const first = render(<Toio transport={a.t} />)
    first.unmount()
    expect(a.t.disconnect).not.toHaveBeenCalled()
    const b = fake()
    const second = render(<Toio transport={b.t} />)
    await click(second.container, '#toio-connect')
    second.unmount()
    expect(b.t.disconnect).toHaveBeenCalledTimes(1)
  })
})
