import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Maze from './Maze'

describe('迷路モード（#429）', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('壁には止まるパターン、通路にはまっすぐ進むパターン、スタートとゴールが出る', () => {
    render(<Maze />)
    expect(screen.getByRole('heading', { name: '迷路モード' })).toBeTruthy()
    expect(document.querySelectorAll('[data-pattern="stop"]').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('[data-pattern="straight"]').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('[data-pattern="start"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-pattern="goal"]')).toHaveLength(1)
    expect(screen.getByRole('button', { name: '迷路を印刷する' })).toBeTruthy()
  })

  it('壁の厚さは通路の半分（#440）', () => {
    render(<Maze />)
    const grid = document.querySelector('.maze-grid') as HTMLElement
    // 偶数番目の壁列・壁行は0.5fr、奇数番目の通路列・通路行は1fr
    expect(grid.style.gridTemplateColumns).toBe('0.5fr 1fr 0.5fr 1fr 0.5fr 1fr 0.5fr 1fr 0.5fr 1fr 0.5fr 1fr 0.5fr')
    expect(grid.style.gridTemplateRows).toBe('0.5fr 1fr 0.5fr 1fr 0.5fr 1fr 0.5fr 1fr 0.5fr')
  })

  it('条件プログラムを組める（もしぶつかったら右へ90度回転）', () => {
    render(<Maze />)
    const bump = screen.getByLabelText('もしぶつかったら') as HTMLSelectElement
    fireEvent.change(bump, { target: { value: 'turn-right' } })
    expect(bump.value).toBe('turn-right')
    expect(screen.getByLabelText('もし右が開いていたら')).toBeTruthy()
    expect(screen.getByLabelText('もしゴールに着いたら')).toBeTruthy()
  })

  it('プレイすると自動走行し、ゴールに着いた結果が出る。途中で止めることもできる', () => {
    vi.useFakeTimers()
    render(<Maze />)
    fireEvent.click(screen.getByRole('button', { name: '▶ プレイ' }))
    expect(screen.getByRole('status').textContent).toContain('自動走行中')
    fireEvent.click(screen.getByRole('button', { name: '止める' }))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    // 止めたので、結果は確定しない
    expect(screen.getByRole('status').textContent).toContain('自動走行中')

    fireEvent.click(screen.getByRole('button', { name: '▶ プレイ' }))
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByRole('status').textContent).toContain('ゴールに着きました')
  })

  it('別の迷路にできる', () => {
    render(<Maze />)
    const before = document.querySelector('.maze-grid')?.innerHTML
    fireEvent.click(screen.getByRole('button', { name: '別の迷路にする' }))
    expect(document.querySelector('.maze-grid')?.innerHTML).not.toBe(before)
  })
})
