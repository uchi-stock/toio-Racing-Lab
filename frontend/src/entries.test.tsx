import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 画面ごとの入口（main*.tsx）は、HTMLの #root へ、画面を差し込むだけ。
// 差し込めること（#root に画面が出ること）を、すべての入口で確かめる。画面の中身は、偽物に置き換える
const ENTRIES = [
  { entry: './main', screen: './App', text: 'アプリの画面' },
  { entry: './main-info', screen: './Info', text: '情報の画面' },
  { entry: './main-play', screen: './Play', text: '手動運転の画面' },
  { entry: './main-results', screen: './Results', text: '走行結果の画面' },
  { entry: './main-train', screen: './Train', text: '学習の画面' },
  { entry: './main-simulator', screen: './Simulator', text: 'シミュレーターの画面' },
  { entry: './main-toio', screen: './Toio', text: 'toioの確認の画面' },
  { entry: './main-urban', screen: './Urban', text: '公道モードの画面' },
  { entry: './main-maze', screen: './Maze', text: '迷路モードの画面' },
]

describe('画面の入口', () => {
  beforeEach(() => {
    vi.resetModules()
    document.body.innerHTML = '<div id="root"><div id="initial-loading"></div></div>'
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.doUnmock('./App')
  })

  for (const { entry, screen, text } of ENTRIES) {
    it(`${entry} は、#root に「${text}」を出し、初めの読み込み表示を置き換える`, async () => {
      vi.doMock(screen, () => ({ default: () => <p>{text}</p> }))
      await import(/* @vite-ignore */ entry)
      await vi.waitFor(() => expect(document.getElementById('root')?.textContent).toBe(text))
      expect(document.getElementById('initial-loading')).toBeNull()
      vi.doUnmock(screen)
    })
  }
})
