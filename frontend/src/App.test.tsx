import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

// 入口の画面は、中の画面（プレビュー）と、共通の枠（タブ）を組み合わせるだけ。通信は、偽物に置き換える
vi.mock('./Preview', () => ({ default: () => <p>プレビューの中身</p> }))
vi.mock('./Shell', () => ({
  default: ({ active, children }: { active: string; children: React.ReactNode }) => (
    <div data-active={active}>{children}</div>
  ),
}))

afterEach(cleanup)

describe('App', () => {
  it('「プレビュー」を選んだ状態の枠に、プレビューの画面を入れる', () => {
    const { container } = render(<App />)
    expect(screen.getByText('プレビューの中身')).toBeTruthy()
    expect(container.querySelector('[data-active="preview"]')).not.toBeNull()
  })
})
