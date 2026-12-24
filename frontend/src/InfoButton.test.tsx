import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import InfoButton from './InfoButton'

afterEach(cleanup)

describe('InfoButton（ℹ️と、解説のモーダル。#334）', () => {
  it('押すと、解説が開く。閉じるボタン・Escで閉じ、ℹ️へフォーカスが戻る', async () => {
    const user = userEvent.setup()
    render(<InfoButton label="標準" title="学習の量: 標準"><p>解説の文章</p></InfoButton>)
    expect(screen.queryByRole('dialog')).toBeNull()
    const button = screen.getByRole('button', { name: '標準の解説を開く' })
    await user.click(button)
    expect(screen.getByRole('dialog', { name: '学習の量: 標準' }).textContent).toContain('解説の文章')
    await user.click(screen.getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button)
    await user.click(button)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('見出しを省くと、label が見出しになる。モーダルは、置いた場所の外（body の直下）に出る', async () => {
    const { container } = render(<InfoButton label="学習"><p>手順</p></InfoButton>)
    await userEvent.setup().click(screen.getByRole('button', { name: '学習の解説を開く' }))
    expect(container.contains(screen.getByRole('dialog', { name: '学習' }))).toBe(false)
  })
})
