import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultForm, type Options } from './lib/training'
import { useState } from 'react'
import { ModePicker, ReactionPanel, WeightsPanel } from './TrainForm'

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

const WEIGHT_OPTIONS: Options = {
  ...OPTIONS,
  reward_defaults: { progress: 1, speed: 0.1, lateral: 0.5, heading: 0.2, smoothness: 0.1, time_cost: 0.1, idle_turn: 0.3, edge_proximity: 0.3, inner_proximity: 0.5 },
}

/** 報酬パネルを、実際の画面と同じく状態を持って出す */
function WeightsHarness() {
  const [form, setForm] = useState(() => defaultForm(WEIGHT_OPTIONS))
  return <WeightsPanel form={form} options={WEIGHT_OPTIONS} set={(patch) => setForm((f) => ({ ...f, ...patch }))} />
}
const weightValue = (key: string) => document.querySelector(`[data-weight-value="${key}"]`)?.textContent

describe('報酬スライダーの指での操作（#486）', () => {
  it('−／＋で1ステップずつ正確に変えられ、変更中は色以外（バッジ）でも分かる', async () => {
    const user = userEvent.setup()
    render(<WeightsHarness />)
    expect(weightValue('speed')).toBe('0.1')
    expect(document.querySelector('[data-weight-reset="speed"]')).toBeNull() // 初期値の項目に、リセットは出さない
    await user.click(screen.getByRole('button', { name: '速さを増やす' }))
    expect(weightValue('speed')).toBe('0.15')
    expect(document.body.textContent).toContain('● 変更中')
    await user.click(screen.getByRole('button', { name: '速さを減らす' }))
    expect(weightValue('speed')).toBe('0.1')
    expect(document.body.textContent).not.toContain('● 変更中')
  })

  it('数値をタップして直接入力できる。範囲外は丸め、Escでは取り消す', async () => {
    const user = userEvent.setup()
    render(<WeightsHarness />)
    await user.click(document.querySelector('[data-weight-value="speed"]') as HTMLElement)
    const input = document.querySelector('[data-weight-input="speed"]') as HTMLInputElement
    await user.clear(input)
    await user.type(input, '0.42{Enter}')
    expect(weightValue('speed')).toBe('0.42')
    await user.click(document.querySelector('[data-weight-value="speed"]') as HTMLElement)
    const again = document.querySelector('[data-weight-input="speed"]') as HTMLInputElement
    await user.clear(again)
    await user.type(again, '9{Enter}') // 速さの上限は1
    expect(weightValue('speed')).toBe('1')
    expect((screen.getByRole('button', { name: '速さを増やす' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(document.querySelector('[data-weight-value="speed"]') as HTMLElement)
    const third = document.querySelector('[data-weight-input="speed"]') as HTMLInputElement
    await user.clear(third)
    await user.type(third, '0.5{Escape}')
    expect(weightValue('speed')).toBe('1')
  })

  it('変更した項目だけを初期値へ戻せる', async () => {
    const user = userEvent.setup()
    render(<WeightsHarness />)
    await user.click(screen.getByRole('button', { name: '速さを増やす' }))
    await user.click(screen.getByRole('button', { name: '向きを増やす' }))
    expect(document.querySelector('#weights-state')?.textContent).toBe('2項目を変更')
    await user.click(screen.getByRole('button', { name: '速さを初期値に戻す' }))
    expect(weightValue('speed')).toBe('0.1')
    expect(weightValue('heading')).toBe('0.25')
    expect(document.querySelector('#weights-state')?.textContent).toBe('1項目を変更')
  })

  it('スライダーは初期値の近くで吸着するが、−／＋では吸着しない', async () => {
    const user = userEvent.setup()
    render(<WeightsHarness />)
    const slider = document.querySelector('[data-weight="speed"]') as HTMLInputElement
    fireEvent.change(slider, { target: { value: '0.15' } }) // 初期値0.1の1ステップ隣は、吸着して初期値のまま
    expect(weightValue('speed')).toBe('0.1')
    fireEvent.change(slider, { target: { value: '0.3' } })
    expect(weightValue('speed')).toBe('0.3')
    fireEvent.change(slider, { target: { value: '0.15' } }) // 戻すときも吸着する
    expect(weightValue('speed')).toBe('0.1')
    await user.click(screen.getByRole('button', { name: '速さを増やす' })) // 細かい値は、＋で入れられる
    expect(weightValue('speed')).toBe('0.15')
  })
})

describe('反応の遅れが指定できない理由の表示（#486）', () => {
  it('先読み方式では、折りたたみの見出しに「先読み方式のため指定不可」と出る', () => {
    show(OPTIONS, 'lookahead')
    expect(document.querySelector('#reaction-state')?.textContent).toBe('先読み方式のため指定不可')
    expect((document.querySelector('#reaction-panel') as HTMLDetailsElement).open).toBe(false)
  })

  it('指定できる方式では、今の選択を見出しに出す', () => {
    show()
    expect(document.querySelector('#reaction-state')?.textContent).toBe('なし')
  })
})
