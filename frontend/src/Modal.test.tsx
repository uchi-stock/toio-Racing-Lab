import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Modal from './Modal'

afterEach(() => { cleanup(); document.body.style.overflow = '' })

describe('Modal（共通のモーダル。#227）', () => {
  it('タイトル付きのダイアログとして出る。開いている間、後ろの画面のスクロールを止め、閉じたら戻す', () => {
    document.body.style.overflow = 'auto'
    const { unmount } = render(<Modal title="詳細" onClose={() => {}}><p>中身</p></Modal>)
    const dialog = screen.getByRole('dialog', { name: '詳細' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.textContent).toContain('中身')
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('auto')
  })

  it('閉じる操作: 閉じるボタン・Escキー・外側のタップ。モーダルの中のタップでは閉じない', () => {
    const onClose = vi.fn()
    const { container } = render(<Modal title="詳細" onClose={onClose}><button type="button">中のボタン</button></Modal>)
    fireEvent.click(screen.getByRole('button', { name: '中のボタン' }))
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(container.querySelector('.sheet-backdrop') as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('returnFocus を渡すと、閉じたあと、開く前の要素ではなく、そちらへフォーカスが戻る（iOS Safari は、タップしたボタンにフォーカスが乗らない）', () => {
    const target = document.createElement('button')
    document.body.appendChild(target)
    const ref = { current: target }
    const { unmount } = render(<Modal title="詳細" onClose={() => {}} returnFocus={ref}><p>中身</p></Modal>)
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
    unmount()
    expect(document.activeElement).toBe(target)
    target.remove()
  })

  it('開いたらモーダルにフォーカスが移り、閉じたら、開く前の要素へ戻る。Tabは、中で回る', () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const { unmount } = render(<Modal title="詳細" onClose={() => {}}><a href="#x">リンク</a></Modal>)
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
    const close = screen.getByRole('button', { name: '閉じる' }), link = screen.getByRole('link', { name: 'リンク' })
    link.focus()
    fireEvent.keyDown(document, { key: 'Tab' }) // 最後の要素から、最初へ
    expect(document.activeElement).toBe(close)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true }) // 最初の要素から、最後へ
    expect(document.activeElement).toBe(link)
    unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })
})
