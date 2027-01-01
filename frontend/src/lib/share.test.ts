import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyPageUrl, shareUrl } from './share'

const setClipboard = (value: unknown) => Object.defineProperty(navigator, 'clipboard', { value, configurable: true })
const setExecCommand = (value: unknown) => Object.defineProperty(document, 'execCommand', { value, configurable: true })

afterEach(() => {
  setClipboard(undefined)
  setExecCommand(undefined)
  document.body.innerHTML = ''
})

describe('shareUrl（共有するアドレス #681）', () => {
  it('画面の選択（版・コース・モデル・走行履歴の詳細・学習の設定など）は、そのまま残す', () => {
    for (const path of [
      '/?v=v9&course=fuji&model=ppo-a&fastest=1',
      '/results.html?v=v5&sort=fuji&dir=desc&run=ad',
      '/train.html?from=ppo1&v=v8',
      '/simulator.html?job=t1&v=v9&course=oval',
      '/maze.html',
    ]) expect(shareUrl(`https://app.example.com${path}`)).toBe(`https://app.example.com${path}`)
  })

  it('トークン・メール・利用者名・# 以降は、入れない', () => {
    const url = shareUrl('https://user:pass@app.example.com/?v=v9&token=dummy&id_token=dummy&session_token=dummy&email=someone%40example.com&code=dummy&course=fuji#access_token=dummy')
    expect(url).toBe('https://app.example.com/?v=v9&course=fuji')
  })

  it('指定しないときは、今の画面のアドレス', () => {
    history.replaceState(null, '', '/?v=v5&course=fuji')
    expect(shareUrl()).toBe(`${location.origin}/?v=v5&course=fuji`)
    history.replaceState(null, '', '/')
  })
})

describe('copyPageUrl（#481・#681）', () => {
  it('Clipboard APIで、指定したURL（指定しないときは、このページ）をコピーする', async () => {
    const writeText = vi.fn(async () => {})
    setClipboard({ writeText })
    await expect(copyPageUrl('https://app.example.com/a')).resolves.toBe(true)
    await expect(copyPageUrl()).resolves.toBe(true)
    expect(writeText.mock.calls).toEqual([['https://app.example.com/a'], [location.href]])
  })

  it('Clipboard APIが失敗したら、一時的な入力欄で試し、入力欄を消して、フォーカスを戻す', async () => {
    setClipboard({ writeText: vi.fn(async () => { throw new Error('denied') }) })
    let selected = ''
    setExecCommand(vi.fn(() => { selected = document.querySelector('textarea')?.value ?? ''; return true }))
    const button = document.body.appendChild(document.createElement('button'))
    button.focus()
    await expect(copyPageUrl('https://app.example.com/b')).resolves.toBe(true)
    expect(selected).toBe('https://app.example.com/b')
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('コピーの手段が何も無くても、例外にせず、失敗を返す', async () => {
    setClipboard(undefined)
    setExecCommand(undefined)
    await expect(copyPageUrl()).resolves.toBe(false)
    expect(document.querySelector('textarea')).toBeNull()
  })
})
