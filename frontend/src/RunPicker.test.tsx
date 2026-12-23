import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { shortRunName, splitRuns } from './lib/data'
import type { Run } from './lib/types'
import RunPicker, { RunButtons } from './RunPicker'

const run = (id: string, archived = false): Run =>
  ({ id, name: `モデル${id}`, kind: 'ppo', created: '', summary: { completed: 1, total_time: 1 }, ...(archived ? { archived: true } : {}) }) as Run

const RUNS = [run('a', true), run('b', true), run('main1'), run('main2')]

describe('RunPicker', () => {
  it('選択欄には、メインだけが出て、アーカイブは別枠に分かれる（#126）', () => {
    const { container } = render(<RunPicker id="model" runs={RUNS} value="main1" onChange={() => {}} />)
    expect([...container.querySelectorAll('#model option')].map((o) => o.getAttribute('value'))).toEqual(['main1', 'main2'])
    expect(container.querySelector('details.archive summary')?.textContent).toBe('アーカイブ（過去のモデル 2件）')
    expect([...container.querySelectorAll('#model-archive option')].map((o) => o.getAttribute('value'))).toEqual(['', 'a', 'b'])
    expect((container.querySelector('details.archive') as HTMLDetailsElement).open).toBe(false) // メインを選んでいる間は、閉じている
  })

  it('アーカイブのモデルを選んでいるときは、枠が開いて、そこで選ばれる', () => {
    const { container } = render(<RunPicker id="model" runs={RUNS} value="b" onChange={() => {}} />)
    expect((container.querySelector('details.archive') as HTMLDetailsElement).open).toBe(true)
    expect((container.querySelector('#model-archive') as HTMLSelectElement).value).toBe('b')
    expect(container.querySelector('#model option[disabled]')?.textContent).toContain('アーカイブのモデルを選択中')
  })

  it('どちらの選択欄からでも、選んだモデルのIDが渡る', () => {
    const onChange = vi.fn()
    const { container } = render(<RunPicker id="model" runs={RUNS} value="main1" onChange={onChange} />)
    fireEvent.change(container.querySelector('#model') as HTMLElement, { target: { value: 'main2' } })
    fireEvent.change(container.querySelector('#model-archive') as HTMLElement, { target: { value: 'a' } })
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['main2', 'a'])
  })

  it('アーカイブが無い（古い結果）ときは、枠を出さず、「なし」の選択肢も付けられる', () => {
    const { container } = render(<RunPicker id="ghost" runs={[run('x'), run('y')]} value="" none="なし" onChange={() => {}} />)
    expect(container.querySelector('details')).toBeNull()
    expect([...container.querySelectorAll('#ghost option')].map((o) => o.getAttribute('value'))).toEqual(['', 'x', 'y'])
  })

  it('splitRuns: 印の無い結果は、メインに入る', () => {
    const { main, archive } = splitRuns([{ archived: true }, {}, { archived: false }])
    expect(main).toHaveLength(2)
    expect(archive).toHaveLength(1)
  })
})

describe('RunButtons（#228）', () => {
  it('メインのモデルが、名前だけのボタンで並ぶ。カッコ付きの補足は無い', () => {
    const runs = [
      { ...run('a'), name: 'PPO（選択式13種類・最速）' }, { ...run('b'), name: 'Pure Pursuit（選択式）' },
      { ...run('c'), name: 'Adaptive Pure Pursuit（先読み調整）' }, run('old', true),
    ]
    const { container } = render(<RunButtons id="model" runs={runs} value="a" onChange={() => {}} />)
    const buttons = [...container.querySelectorAll('#model button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['PPO', 'Pure Pursuit', 'Adaptive Pure Pursuit'])
    expect(buttons.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(container.querySelector('#model-archive')).toBeTruthy() // アーカイブは、別枠の選択欄
  })

  it('ボタンを押すと、そのモデルのIDが渡る。アーカイブは、選択欄から選べる', () => {
    const onChange = vi.fn()
    const { container } = render(<RunButtons id="model" runs={RUNS} value="main1" onChange={onChange} />)
    fireEvent.click(container.querySelector('[data-run="main2"]') as HTMLElement)
    fireEvent.change(container.querySelector('#model-archive') as HTMLElement, { target: { value: 'a' } })
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['main2', 'a'])
  })

  it('アーカイブのモデルを選んでいるときは、枠が開く。メインのボタンは、どれも選ばれていない', () => {
    const { container } = render(<RunButtons id="model" runs={RUNS} value="b" onChange={() => {}} />)
    expect((container.querySelector('details.archive') as HTMLDetailsElement).open).toBe(true)
    expect([...container.querySelectorAll('#model button')].every((b) => b.getAttribute('aria-checked') === 'false')).toBe(true)
  })

  it('shortRunName: 全角・半角のカッコの補足を外す。補足だけの名前は、そのまま', () => {
    expect(shortRunName('PPO（選択式13種類・最速）')).toBe('PPO')
    expect(shortRunName('Pure Pursuit (baseline)')).toBe('Pure Pursuit')
    expect(shortRunName('Adaptive （x） Pure（y）')).toBe('Adaptive Pure')
    expect(shortRunName('（補足だけ）')).toBe('（補足だけ）')
  })
})
