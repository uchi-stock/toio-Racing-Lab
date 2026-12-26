import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Shell from './Shell'

vi.mock('./LoginButton', () => ({ AccountMenu: () => null }))
vi.mock('./pwa/ServiceWorkerRegistration.jsx', () => ({ default: () => null }))
vi.mock('./pwa/UpdateNotifier.jsx', () => ({ default: () => null }))

afterEach(cleanup)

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
