import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import jsQR from 'jsqr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ShareButton from './ShareButton'
import { SESSION_KEY } from './lib/auth'

const el = <T extends Element = HTMLElement>(selector: string) => document.querySelector(selector) as T
const dialog = () => document.querySelector('[role="dialog"]')
const open = () => fireEvent.click(el('#share-button'))
const shownUrl = () => el<HTMLInputElement>('#share-url').value
const copy = async () => { await act(async () => { fireEvent.click(el('#share-copy')) }) }
const setClipboard = (value: unknown) => Object.defineProperty(navigator, 'clipboard', { value, configurable: true })

/** 画面に出たQRコード（SVG）を、白黒の画像にして、読み取る。1行ずつの黒い帯（M x y h 幅 v1 …）で、描かれている */
function decodeQr(): string | undefined {
  const svg = el<SVGSVGElement>('.share-qr svg')
  const cells = Number(svg.getAttribute('viewBox')?.split(' ')[2])
  const scale = 4
  const size = cells * scale
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255)
  const path = svg.querySelectorAll('path')[1].getAttribute('d') ?? ''
  for (const [, x, y, width] of path.matchAll(/M(\d+)[ ,](\d+) ?h(\d+)v1H\d+z/g)) {
    for (let py = Number(y) * scale; py < (Number(y) + 1) * scale; py += 1) {
      for (let px = Number(x) * scale; px < (Number(x) + Number(width)) * scale; px += 1) {
        pixels.fill(0, (py * size + px) * 4, (py * size + px) * 4 + 3)
      }
    }
  }
  return jsQR(pixels, size, size)?.data
}

beforeEach(() => { history.replaceState(null, '', '/?v=v9&course=fuji&model=ppo-a') })
afterEach(() => {
  cleanup()
  setClipboard(undefined)
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

describe('ShareButton（リンク共有 #681）', () => {
  it('アクセシビリティ名のあるボタンを押すと、今のアドレス・コピー・QRコードが、モーダルに出る', () => {
    render(<ShareButton />)
    expect(el('#share-button').getAttribute('aria-label')).toBe('このページを共有')
    expect(dialog()).toBeNull()
    open()
    expect(dialog()?.textContent).toContain('このページを共有')
    expect(shownUrl()).toBe(location.href)
    expect(el<HTMLInputElement>('#share-url').readOnly).toBe(true)
    expect(el('#share-copy').textContent).toBe('コピー')
    expect(el('.share-qr svg')).not.toBeNull()
  })

  it('✕・外を押す・Escapeで閉じる。閉じたら、共有のボタンへ、フォーカスを戻す', () => {
    render(<ShareButton />)
    for (const close of [
      () => fireEvent.click(el('.sheet-close')),
      () => fireEvent.click(el('.sheet-backdrop')),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
    ]) {
      open()
      expect(dialog()).not.toBeNull()
      close()
      expect(dialog()).toBeNull()
      expect(document.activeElement).toBe(el('#share-button'))
    }
  })

  it('コース・AIを選び直したあとに開くと、最新のアドレスになる', () => {
    render(<ShareButton />)
    open()
    expect(shownUrl()).toContain('course=fuji&model=ppo-a')
    fireEvent.click(el('.sheet-close'))
    history.replaceState(null, '', '/?v=v9&course=suzuka-circuit&model=ppo-b')
    open()
    expect(shownUrl()).toContain('course=suzuka-circuit&model=ppo-b')
    expect(decodeQr()).toBe(shownUrl())
  })

  it('QRコードを読み取ると、今のアドレスと一致する', () => {
    history.replaceState(null, '', '/results.html?v=v5&sort=fuji&dir=desc&run=20261223-ppo-lookahead-speed-residual-200k')
    render(<ShareButton />)
    open()
    expect(decodeQr()).toBe(location.href)
  })

  it('QRコードは画面の中で描き、外部へのネットワーク要求を出さない', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    render(<ShareButton />)
    open()
    expect(el('.share-qr svg')).not.toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    // 画像・スクリプトなど、読み込みが起きる要素も、無い
    expect(dialog()?.querySelectorAll('img, image, script, link, iframe, object, [src], [href]')).toHaveLength(0)
  })

  it('ログイン中でも、また、アドレスに紛れていても、トークン・メールは、共有するアドレスに入らない', () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: 'dummy-session', expiresAt: Math.floor(Date.now() / 1000) + 3600, userId: 'google:dummy' }))
    history.replaceState(null, '', '/?course=fuji&token=dummy-session&email=someone%40example.com#id_token=dummy')
    render(<ShareButton />)
    open()
    expect(shownUrl()).toBe(`${location.origin}/?course=fuji`)
    expect(decodeQr()).toBe(shownUrl())
  })

  it('コピーに成功したら、「コピーしました」と出す', async () => {
    const writeText = vi.fn(async () => {})
    setClipboard({ writeText })
    render(<ShareButton />)
    open()
    await copy()
    expect(writeText).toHaveBeenCalledWith(location.href)
    await waitFor(() => expect(el('#share-result').textContent).toBe('コピーしました'))
  })

  it('Clipboard APIが無く、コピーできない環境では、失敗を出し、欄を選んで、手でコピーできるようにする', async () => {
    setClipboard(undefined)
    render(<ShareButton />)
    open()
    await copy()
    expect(el('#share-result').textContent).toContain('コピーできませんでした')
    const field = el<HTMLInputElement>('#share-url')
    expect(document.activeElement).toBe(field)
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length])
  })
})
