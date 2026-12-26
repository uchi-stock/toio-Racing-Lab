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
    // スタートとゴールも、半分ブロック2つ分×2つ分で表す
    expect(document.querySelectorAll('[data-pattern="start"]')).toHaveLength(4)
    expect(document.querySelectorAll('[data-pattern="goal"]')).toHaveLength(4)
    expect(screen.getByText('スタート')).toBeTruthy()
    expect(screen.getByText('ゴール')).toBeTruthy()
    expect(screen.getByRole('button', { name: '迷路を印刷する' })).toBeTruthy()
  })

  it('全ブロックが半分の大きさで統一され、壁の厚さは通路の半分（#440・#457）', () => {
    render(<Maze />)
    const grid = document.querySelector('.maze-grid') as HTMLElement
    // 壁は半分ブロック1つ分、通路は半分ブロック2つ分。どのブロックも同じ1fr
    expect(grid.style.gridTemplateColumns).toBe('repeat(19, 1fr)')
    expect(grid.style.gridTemplateRows).toBe('repeat(13, 1fr)')
    expect(document.querySelectorAll('.maze-cell')).toHaveLength(19 * 13)
  })

  it('toioはブロックに張り付かず、連続座標の上を滑らかに動く（#457）', () => {
    vi.useFakeTimers()
    render(<Maze />)
    const agent = document.querySelector('.maze-agent') as HTMLElement
    const startLeft = agent.style.left
    fireEvent.click(screen.getByRole('button', { name: '▶ プレイ' }))
    act(() => {
      vi.advanceTimersByTime(350)
    })
    // 途中の位置は、ブロックの中心ではない連続した位置になる
    expect(agent.style.left).not.toBe(startLeft)
    expect(agent.style.transform).toContain('rotate(')
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByRole('status').textContent).toContain('ゴールに着きました')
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

  it('プレイ／止める／結果は、画面下部の固定バーにあり、盤面と同時に見える（#482）', () => {
    render(<Maze />)
    const bar = document.querySelector('#maze-play-bar') as HTMLElement
    expect(bar.className).toContain('bottom-bar')
    expect(bar.contains(screen.getByRole('button', { name: '▶ プレイ' }))).toBe(true)
    expect(bar.contains(screen.getByRole('button', { name: '止める' }))).toBe(true)
    expect(bar.querySelector('#maze-result')?.textContent).toContain('自動走行します') // 始める前も、結果の場所が分かる
    // 条件プログラムより後ろ（読み上げ順は、盤面→条件→再生）に置く
    const editor = screen.getByLabelText('もしぶつかったら')
    expect(editor.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('条件プログラムを編集した位置からプレイしても、盤面が見える位置へ戻る（#482）', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    render(<Maze />)
    fireEvent.click(screen.getByRole('button', { name: '▶ プレイ' }))
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }))
    expect(screen.getByRole('status').textContent).toContain('自動走行中')
  })

  it('別の迷路にできる', () => {
    render(<Maze />)
    const before = document.querySelector('.maze-grid')?.innerHTML
    fireEvent.click(screen.getByRole('button', { name: '別の迷路にする' }))
    expect(document.querySelector('.maze-grid')?.innerHTML).not.toBe(before)
  })
})
