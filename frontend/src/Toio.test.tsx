import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Toio from './Toio'
import type { BleTransport } from './lib/toio'

const bytes = (...b: number[]) => new DataView(new Uint8Array(b).buffer)
const POSITION = bytes(0x01, 0xc5, 0x02, 0x7f, 0x01, 0x32, 0x01, 0xbc, 0x02, 0x82, 0x01, 0x32, 0x01) // x709 y383 306° / センサー 700,386

function fake(opts: { failWith?: Error } = {}) {
  let notify: (d: DataView) => void = () => {}
  let gone: () => void = () => {}
  const t = {
    connect: vi.fn(async () => { if (opts.failWith) throw opts.failWith }),
    disconnect: vi.fn(),
    onNotify: (cb: (d: DataView) => void) => { notify = cb },
    onDisconnect: (cb: () => void) => { gone = cb },
  } satisfies BleTransport
  return { t, emit: (d: DataView) => act(() => notify(d)), drop: () => act(() => gone()) }
}

const text = (c: HTMLElement, sel: string) => c.querySelector(sel)?.textContent ?? ''
const click = async (c: HTMLElement, sel: string) => { await act(async () => { fireEvent.click(c.querySelector(sel) as HTMLElement) }) }

beforeEach(() => { history.replaceState(null, '', '/toio.html') })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('toioとの接続（確認用の画面）', () => {
  it('Web Bluetoothが無い環境（iOS Safari・jsdom）は、接続できない旨とBluefyの案内を出す。接続は押せず、例外も出ない', () => {
    const { container } = render(<Toio />) // navigator.bluetooth が無い
    expect(text(container, '#toio-unsupported')).toContain('toioに接続できません')
    expect(text(container, '#toio-unsupported')).toContain('Bluefy')
    expect(text(container, '#toio-link')).toContain('使えません')
    expect((container.querySelector('#toio-connect') as HTMLButtonElement).disabled).toBe(true)
    expect((container.querySelector('#toio-disconnect') as HTMLButtonElement).disabled).toBe(true)
    expect(container.querySelector('#toio-pose')).toBeNull()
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
