import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { shortRunName, splitRuns } from './lib/data'
import type { Run } from './lib/types'
import RunPicker, { RunButtons, runButtonMeta } from './RunPicker'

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
  it('メインのモデルが、名前と成績のボタンで並ぶ。カッコ付きの補足は無い（#493）', () => {
    const runs = [
      { ...run('a'), name: 'PPO（選択式13種類・最速）' }, { ...run('b'), name: 'Pure Pursuit（選択式）' },
      { ...run('c'), name: 'Adaptive Pure Pursuit（先読み調整）' }, run('old', true),
    ]
    const { container } = render(<RunButtons id="model" runs={runs} value="a" onChange={() => {}} />)
    const buttons = [...container.querySelectorAll('#model button')]
    expect(buttons.map((b) => b.querySelector('.model-name')?.textContent)).toEqual(['PPO', 'Pure Pursuit', 'Adaptive Pure Pursuit'])
    expect(buttons.map((b) => b.querySelector('.run-meta')?.textContent)).toEqual(['合計 1.0秒', '合計 1.0秒', '合計 1.0秒'])
    expect(buttons.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(container.querySelector('#model-archive, details.archive')).toBeNull() // アーカイブ（過去のモデル）のリンクは出さない（#462）
  })

  it('ボタンを押すと、そのモデルのIDが渡る', () => {
    const onChange = vi.fn()
    const { container } = render(<RunButtons id="model" runs={RUNS} value="main1" onChange={onChange} />)
    fireEvent.click(container.querySelector('[data-run="main2"]') as HTMLElement)
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(['main2'])
  })

  it('アーカイブのモデルを選んでいても、枠は出ない。メインのボタンは、どれも選ばれていない（#462）', () => {
    const { container } = render(<RunButtons id="model" runs={RUNS} value="b" onChange={() => {}} />)
    expect(container.querySelector('details.archive')).toBeNull()
    expect([...container.querySelectorAll('#model button')].every((b) => b.getAttribute('aria-checked') === 'false')).toBe(true)
  })

  it('今のコースのタイムを出し、未計測にはバッジを付ける（#493）', () => {
    const runs: Run[] = [
      { ...run('a'), summary: { completed: 2, total_time: 20, lap_times: { fuji: 12.34, oval: null } } },
      { ...run('b'), unmeasured: true, summary: { completed: 0, total_time: null, lap_times: {} } },
      { ...run('c'), unmeasuredCourses: ['fuji'], summary: { completed: 1, total_time: 9, lap_times: { oval: 9 } } },
    ]
    const { container } = render(<RunButtons id="model" runs={runs} value="a" courseId="fuji" onChange={() => {}} />)
    expect(container.querySelector('[data-run="a"] .run-meta')?.textContent).toBe('12.34秒')
    expect(container.querySelector('[data-run="b"] .unmeasured-badge')?.textContent).toBe('未計測')
    expect(container.querySelector('[data-run="c"] .unmeasured-badge')?.textContent).toBe('未計測') // このコースだけ未計測
    // コースを変えると、そのコースの成績になる。未完走と未計測は分ける
    expect(runButtonMeta(runs[0], 'oval')).toEqual({ text: '未完走', unmeasured: false })
    expect(runButtonMeta(runs[2], 'oval')).toEqual({ text: '9.00秒', unmeasured: false })
    // コース別タイムが無い結果は、合計タイムを出す
    expect(runButtonMeta(run('x'), 'fuji')).toEqual({ text: '合計 1.0秒', unmeasured: false })
  })

  it('shortRunName: 全角・半角のカッコの補足を外す。補足だけの名前は、そのまま', () => {
    expect(shortRunName('PPO（選択式13種類・最速）')).toBe('PPO')
    expect(shortRunName('Pure Pursuit (baseline)')).toBe('Pure Pursuit')
    expect(shortRunName('Adaptive （x） Pure（y）')).toBe('Adaptive Pure')
    expect(shortRunName('（補足だけ）')).toBe('（補足だけ）')
  })
})
