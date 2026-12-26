import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ExplanationButton } from './Explanation'
import { ApiError, type Job } from './lib/training'

const job = { training_id: 't1', status: 'COMPLETED' } as Job

describe('ExplanationButton（#168）', () => {
  it('押したときだけ解説を作り、文章と注意書きを出す', async () => {
    const explanation = vi.fn(async () => ({
      explanation: { text: '結果は、まずまずです。\n次の提案: 速さの重みを少し上げる。', created_at: null, cached: false },
      limits: { per_user_daily: 10, global_daily: 50, used_today: 1, remaining_today: 9 },
    }))
    render(<ExplanationButton job={job} api={{ explanation } as never} />)
    expect(explanation).not.toHaveBeenCalled() // 自動では作らない
    fireEvent.click(screen.getByRole('button', { name: '解説を見る' }))
    await waitFor(() => expect(screen.getByText(/まずまずです/)).toBeTruthy())
    expect(screen.getByText('AIによる解説です。誤りがありえます。')).toBeTruthy()
    expect(explanation).toHaveBeenCalledWith('t1')
  })

  it('準備中・上限などの理由を、そのまま出す', async () => {
    const explanation = vi.fn(async () => { throw new ApiError('解説は、まだ準備中です', 503) })
    render(<ExplanationButton job={job} api={{ explanation } as never} />)
    fireEvent.click(screen.getByRole('button', { name: '解説を見る' }))
    await waitFor(() => expect(screen.getByText('解説は、まだ準備中です')).toBeTruthy())
  })
})
