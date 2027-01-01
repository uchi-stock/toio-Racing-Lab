import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Shell from './Shell'

vi.mock('./LoginButton', () => ({ AccountMenu: () => null }))
vi.mock('./pwa/ServiceWorkerRegistration.jsx', () => ({ default: () => null }))
vi.mock('./pwa/UpdateNotifier.jsx', () => ({ default: () => null }))

afterEach(cleanup)

describe('Shell（「はじめての方へ」の入口 #682）', () => {
  it('どの画面でも、見出しの行のすぐ下に、説明の文書を新しいタブで開くリンクがある', () => {
    // active なしは、情報・toioとの接続の画面
    for (const active of ['preview', 'train', 'results', 'play', 'urban', 'maze', undefined] as const) {
      const { container } = render(
        <Shell active={active}>
          <p>中身</p>
        </Shell>,
      )
      const link = container.querySelector('.app-head + a.app-guide')
      expect(link?.textContent, String(active)).toBe('はじめての方へ')
      expect(link?.getAttribute('href')).toBe('https://github.com/uchi-stock/toio-Racing-Lab/blob/main/docs/getting-started.md')
      expect(link?.getAttribute('target')).toBe('_blank')
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
      cleanup()
    }
  })
})

describe('Shell（リンク共有の入口 #681）', () => {
  it('どの画面でも、見出しの行のタイトルの右に、共有のボタンがある', () => {
    for (const active of ['preview', 'train', 'results', 'play', 'urban', 'maze', undefined] as const) {
      const { container } = render(
        <Shell active={active}>
          <p>中身</p>
        </Shell>,
      )
      const button = container.querySelector('.app-head h1 + button')
      expect(button?.getAttribute('aria-label'), String(active)).toBe('このページを共有')
      cleanup()
    }
  })
})

describe('Shell（下部のモード切り替え #558）', () => {
  it('タブはプレビュー・学習・走行履歴・手動運転・公道・迷路の順で、先頭4件が初期表示、公道・迷路は横スクロールの先にある', () => {
    const { container } = render(
      <Shell active="preview">
        <p>中身</p>
      </Shell>,
    )
    const tabs = [...container.querySelectorAll('nav.tabs a')]
    expect(tabs.map((a) => a.textContent)).toEqual(['プレビュー', '学習', '走行履歴', '手動運転', '公道', '迷路'])
    expect(tabs.map((a) => a.getAttribute('href'))).toEqual(['./', 'train.html', 'results.html', 'play.html', 'urban.html', 'maze.html'])
    expect(container.querySelector('nav.tabs a.on')?.textContent).toBe('プレビュー')
  })

  it('公道・迷路の画面では、そのタブが選択状態になる', () => {
    for (const [active, label] of [['urban', '公道'], ['maze', '迷路']] as const) {
      const { container } = render(
        <Shell active={active}>
          <p>中身</p>
        </Shell>,
      )
      expect(container.querySelector('nav.tabs a.on')?.textContent).toBe(label)
      cleanup()
    }
  })
})

describe('Shell（他のアプリの紹介 #669）', () => {
  it('どの画面でも、中身の後ろ（一番下）に、ハブの「遊び・ゲーム」の一覧へのリンクがある。URLは、共通部品が作る', () => {
    for (const active of ['preview', 'train', 'results', 'play', 'urban', 'maze', undefined] as const) {
      const { container } = render(
        <Shell active={active}>
          <p id="body-text">中身</p>
        </Shell>,
      )
      const link = container.querySelector('.other-apps a')
      expect(link?.textContent, String(active)).toBe('遊び・ゲームのアプリ一覧を見る →')
      expect(link?.getAttribute('href')).toBe('https://bamiyanapp.github.io/dev-standards/#play')
      const body = container.querySelector('#body-text') as Element
      expect(body.compareDocumentPosition(link as Element) & Node.DOCUMENT_POSITION_FOLLOWING, '中身より後ろ').toBeTruthy()
      cleanup()
    }
  })

  it('アプリの一覧は出さない（リンク1本だけ）', () => {
    const { container } = render(
      <Shell active="preview">
        <p>中身</p>
      </Shell>,
    )
    expect(container.querySelectorAll('.other-apps a')).toHaveLength(1)
    expect(container.querySelector('.other-apps ul')).toBeNull()
  })
})
