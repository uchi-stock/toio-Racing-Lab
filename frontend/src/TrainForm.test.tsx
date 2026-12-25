import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultForm, type Options } from './lib/training'
import { ModePicker, ReactionPanel } from './TrainForm'

const OPTIONS: Options = {
  modes: { quick: 50000, standard: 200000, deep: 1000000 }, max_timesteps: 1000000, budget: 0.1,
  action_modes: ['continuous', 'discrete', 'lookahead', 'lookahead_speed', 'lookahead_speed_residual'], reactions: ['none', 'fast', 'human'],
  hyperparameters: [], reward_defaults: {}, limits: { per_user_daily: 50, used_today: 0, remaining_today: 50 },
}
const show = (options = OPTIONS, actionMode = 'discrete') => {
  const set = vi.fn()
  const props = { form: { ...defaultForm(options), actionMode }, options, set }
  render(<><ModePicker {...props} /><ReactionPanel {...props} /></>)
  return set
}

afterEach(cleanup)

describe('選択肢のℹ️の解説（#334）', () => {
  it('操作のしかた・人間らしさの、全ての選択肢にℹ️がある。学習の量は、量ごとのℹ️を置かない', () => {
    show()
    for (const [id, count] of [['modes', 0], ['action-modes', 5], ['reactions', 3]] as const) {
      expect(document.querySelectorAll(`#${id} .choice > .help-btn`), id).toHaveLength(count)
    }
  })

  it('学習の量のℹ️は、タイトルの右側に1つだけあり、統合した解説が開く（#441）', async () => {
    show()
    const label = document.querySelector('#modes-label') as HTMLElement
    expect(label.textContent).toContain('学習の量')
    expect(label.querySelectorAll('.help-btn')).toHaveLength(1)
    await userEvent.setup().click(screen.getByRole('button', { name: '学習の量の解説を開く' }))
    const dialog = screen.getByRole('dialog', { name: '学習の量' })
    expect(dialog.textContent).toContain('クイックがいちばん少なく')
    expect(dialog.textContent).toContain('じっくりがいちばん多い')
  })

  it('ℹ️を押すと、その選択肢の解説が開く。閉じるボタン・Escで閉じる。選ぶ動作は、起きない', async () => {
    const user = userEvent.setup()
    const set = show()
    const info = screen.getByRole('button', { name: '操作のしかた「なめらか（連続）」の解説を開く' })
    await user.click(info)
    expect(screen.getByRole('dialog', { name: '操作のしかた: なめらか（連続）' }).textContent).toContain('左右のモーターの出力')
    await user.click(screen.getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(info)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(set).not.toHaveBeenCalled()
    await user.click(document.querySelector('[data-action="continuous"]') as HTMLElement) // 選ぶ動作は、これまでどおり
    expect(set).toHaveBeenCalledExactlyOnceWith({ actionMode: 'continuous' })
  })

  it('先読み方式で押せない「人間らしさ」の選択肢も、解説は読める', async () => {
    show(OPTIONS, 'lookahead')
    expect((document.querySelector('[data-reaction="human"]') as HTMLButtonElement).disabled).toBe(true)
    await userEvent.setup().click(document.querySelector('#reactions .choice:last-child .help-btn') as HTMLElement)
    expect(screen.getByRole('dialog', { name: '人間らしさ: 人並み' }).textContent).toContain('0.3秒遅れて')
  })

  it('解説の無い選択肢（サーバーにだけ足されたもの）は、ℹ️を出さず、選べる', async () => {
    const set = show({ ...OPTIONS, action_modes: ['discrete', 'brand_new'] })
    const added = document.querySelector('[data-action="brand_new"]') as HTMLElement
    expect(added.parentElement?.querySelector('.help-btn')).toBeNull()
    await userEvent.setup().click(added)
    expect(set).toHaveBeenCalledWith({ actionMode: 'brand_new' })
  })
})
