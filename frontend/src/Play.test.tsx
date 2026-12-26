import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Play, { PlayStage } from './Play'
import { snapPadValue } from './PlayPad'
import type { Run } from './lib/types'

const course = (id: string, label: string) => ({ id, label, width: 20, length: 600, min_radius_ratio: 1.2, centerline: [[0, 0], [200, 0], [200, 100], [0, 100]] as [number, number][] })
const run = (id: string, name: string, extra: Partial<Run> = {}): Run => ({
  id, name, kind: 'ppo', created: '2026-12-22T00:00:00+00:00', summary: { completed: 2, courses: 2, total_time: 9.5 }, ...extra,
})
const RUNS = [run('pp', 'Pure Pursuit', { kind: 'pure-pursuit' }), run('human', 'PPO（人間並み）', { reaction: 'human' })]
const LAPS = { dt: 0.1, laps: { box: { completed: true, lap_time: 4.2, frames: [[0, 0, 0], [1, 0, 0]] }, tri: { completed: false, lap_time: null, frames: [[0, 0, 0]] } } }

const mockFetch = (fail = false) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (fail) return { ok: false, status: 500, json: async () => ({}) } as Response
    let body: unknown = LAPS
    if (/index_(v7|v9|k2)/.test(url)) body = { runs: RUNS }
    else if (/benchmark_(v7|v9|k2)/.test(url)) body = { courses: [course('box', '箱'), course('tri', '三角')], vehicle: { body: 23, wheel_base: 19, max_speed: 250 } }
    return { ok: true, status: 200, json: async () => body } as Response
  }))

type Hook = { state: () => { phase: string } | null; course: () => { id: string } | null; start: () => void; setInput: (l: number, r: number) => void }
const hook = () => (window as unknown as { __play: Hook }).__play

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) // jsdomには、描画が無い
  mockFetch()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const loaded = async () => {
  const r = render(<Play />)
  await waitFor(() => expect(r.container.querySelectorAll('#courses button')).toHaveLength(2))
  await waitFor(() => expect(hook().state()).not.toBeNull())
  return r
}

describe('Play（手動運転）', () => {
  it('コースと、勝負するAIを出す。AIの既定は「人間並み」。コースの寸法と、タブの現在地も出す', async () => {
    const { container } = await loaded()
    expect((container.querySelector('#ghost') as HTMLSelectElement).value).toBe('human')
    expect(container.querySelectorAll('#ghost option')).toHaveLength(3) // なし＋2つ
    expect(container.querySelector('#sub')?.textContent).toBe('箱（幅 20＝約28mm、全長 600＝約83cm）')
    expect(container.querySelector('#courses button.on')?.textContent).toBe('箱')
    expect(container.querySelector('.tabs a.on')?.textContent).toBe('手動運転')
    expect(container.querySelector('#go')?.textContent).toBe('▶ スタート（3秒前から）')
    // #479: 選択は折りたたみ、説明は開始前だけ、パッドに前進・後退・停止を明示
    expect(container.querySelector('#play-pickers summary')?.textContent).toContain('コース・ゴーストを選ぶ')
    expect((container.querySelector('#play-pickers') as HTMLDetailsElement).open).toBe(false)
    expect(container.querySelector('#play-howto')?.textContent).toContain('前進')
    expect(container.querySelector('#padL .pad-forward')?.textContent).toContain('前進')
    expect(container.querySelector('#padL .pad-back')?.textContent).toContain('後退')
    expect(container.querySelector('#padL .pad-stop')?.textContent).toBe('停止')
    expect(container.querySelector('#interrupt')).toBeNull()
  })

  it('パッド中央の不感帯は停止に吸着する（#479）', () => {
    expect(snapPadValue(0)).toBe(0)
    expect(snapPadValue(0.05)).toBe(0)
    expect(snapPadValue(-0.07)).toBe(0)
    expect(snapPadValue(0.2)).toBeCloseTo(0.2)
    expect(snapPadValue(-2)).toBe(-1)
  })

  it('結果はコース上のシートに大きく出し、その場で「もう一度」できる（#479）', () => {
    const onStart = vi.fn()
    const { container } = render(
      <PlayStage
        canvasRef={{ current: null }} ui={{ time: '4.20 秒', banner: 'ゴール!' }} pads={[0, 0]} setPad={() => {}}
        label="↻ もう一度" onStart={onStart} startDisabled={false} phase="done" onInterrupt={() => {}}
        result={[['あなた: ', { b: '4.20 秒' }], [{ b: 'AIに勝ちました！' }, '（1.00 秒差）']]}
      />,
    )
    expect(container.querySelector('.play-course #result')?.textContent).toContain('4.20 秒')
    expect(container.querySelector('#result')?.textContent).toContain('AIに勝ちました')
    fireEvent.click(container.querySelector('#again') as HTMLElement)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('スタートカウントでシグナルの赤いランプが点灯し、GO!で緑になる（#608）', () => {
    const stage = (banner: string) => render(
      <PlayStage
        canvasRef={{ current: null }} ui={{ time: '0.00 秒', banner }} pads={[0, 0]} setPad={() => {}}
        label="カウント中…" onStart={() => {}} startDisabled phase="count" onInterrupt={() => {}} result={[]}
      />,
    )
    const count = stage('2')
    expect(count.container.querySelectorAll('#start-signal .start-lamp.lit')).toHaveLength(2)
    expect(count.container.querySelector('#start-signal')?.getAttribute('aria-label')).toBe('スタートまで2秒')
    cleanup()
    const go = stage('GO!')
    expect(go.container.querySelector('#start-signal.go')).not.toBeNull()
    expect(go.container.querySelectorAll('#start-signal .start-lamp.lit')).toHaveLength(3)
    cleanup()
    const ready = stage('')
    expect(ready.container.querySelector('#start-signal')).toBeNull()
  })

  it('コース集（?v=k2）では、コース集のデータと走りを読み、固定コースとの行き来のリンクを出す（#63）', async () => {
    history.replaceState(null, '', '/play.html?v=k2')
    const { container } = await loaded()
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_k2.json?build='))
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringMatching(/laps_k2\.json\?build=/)))
    expect(container.querySelector('#collection-link')?.getAttribute('href')).toBe('play.html?v=v9')
    history.replaceState(null, '', '/')
  })

  it('アーカイブ（?v=k2）では、オーバル・教習所（v7）も選べ、ゴーストは、v7の走りを読む（#333・#452）', async () => {
    const base = vi.mocked(fetch).getMockImplementation() as (url: string) => Promise<Response>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('benchmark_v7')
      ? { ok: true, status: 200, json: async () => ({ courses: [course('oval', 'オーバル'), course('driving-school', '教習所')] }) } as Response
      : base(url)))
    history.replaceState(null, '', '/play.html?v=k2')
    try {
      const { container } = render(<Play />)
      await waitFor(() => expect(container.querySelectorAll('#courses button')).toHaveLength(4)) // コース集2本＋オーバル・教習所
      expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('laps_v7'))).toBe(false)
      fireEvent.click(container.querySelector('#courses button[data-id="driving-school"]') as HTMLElement)
      await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/human/laps_v7.json?build=')))
      expect(hook().course()?.id).toBe('driving-school')
    } finally {
      history.replaceState(null, '', '/')
    }
  })

  it('標準の画面から、アーカイブへ移れる（#333）。?v=v7 では、v7のデータを読む（#339）', async () => {
    const { container } = await loaded()
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_v9.json?build='))
    expect(container.querySelector('#collection-link')?.getAttribute('href')).toBe('play.html?v=k2')
    expect(container.querySelector('#collection-link')?.textContent).toContain('アーカイブ')
    cleanup()
    history.replaceState(null, '', '/play.html?v=v7')
    const old = await loaded()
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(expect.stringContaining('results/index_v7.json?build='))
    expect(old.container.querySelector('#collection-link')?.getAttribute('href')).toBe('play.html?v=v9')
    history.replaceState(null, '', '/')
  })

  it('未計測のAI（#339）は、最初の相手にしない。選んでも、走りを読みに行かず、「未計測」と分かる', async () => {
    RUNS.push(run('none', '未計測のAI', { reaction: 'human', unmeasured: true, archived: true, summary: { completed: 0, total_time: null } }))
    try {
      const { container } = await loaded()
      expect((container.querySelector('#ghost') as HTMLSelectElement).value).toBe('human')
      const archive = container.querySelector('#ghost-archive') as HTMLSelectElement
      expect(archive.textContent).toContain('未計測のAI（未計測）')
      fireEvent.change(archive, { target: { value: 'none' } })
      await waitFor(() => expect(archive.value).toBe('none'))
      expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('results/none/'))).toBe(false)
    } finally {
      RUNS.pop()
    }
  })

  it('コースを切り替えると、表示が変わり、最初から（スタート前）になる', async () => {
    const { container } = await loaded()
    fireEvent.click(container.querySelector('#courses button[data-id="tri"]') as HTMLElement)
    await waitFor(() => expect(container.querySelector('#sub')?.textContent).toContain('三角'))
    expect(container.querySelector('#courses button.on')?.textContent).toBe('三角')
    expect(hook().course()?.id).toBe('tri')
    expect(hook().state()?.phase).toBe('ready')
  })

  it('自己ベストがあれば、コースの説明に出す', async () => {
    localStorage.setItem('toio-best-box', '12.345')
    const { container } = await loaded()
    await waitFor(() => expect(container.querySelector('#sub')?.textContent).toContain('自己ベスト 12.35 秒'))
  })

  it('スタートを押すと、カウントが始まる。走行中は再スタートと選択を無効にし、中断で戻れる（#479）', async () => {
    const { container } = await loaded()
    fireEvent.click(container.querySelector('#go') as HTMLElement)
    expect(hook().state()?.phase).toBe('count')
    await waitFor(() => expect(container.querySelector('#state')?.textContent).toBe('3'))
    expect((container.querySelector('#go') as HTMLButtonElement).disabled).toBe(true)
    expect(container.querySelector('#play-howto')).toBeNull() // 説明は開始前だけ
    expect((container.querySelector('#courses button') as HTMLButtonElement).disabled).toBe(true)
    expect((container.querySelector('#ghost') as HTMLSelectElement).disabled).toBe(true)
    fireEvent.click(container.querySelector('#interrupt') as HTMLElement)
    await waitFor(() => expect(hook().state()?.phase).toBe('ready'))
    expect((container.querySelector('#go') as HTMLButtonElement).disabled).toBe(false)
    expect(container.querySelector('#interrupt')).toBeNull()
    expect(container.querySelector('#play-howto')).not.toBeNull()
  })

  it('開始前にAIを選び直すと、スタート前に戻る', async () => {
    const { container } = await loaded()
    fireEvent.change(container.querySelector('#ghost') as HTMLElement, { target: { value: '' } })
    await waitFor(() => expect(hook().state()?.phase).toBe('ready'))
  })

  it('キーボード（左 W/S、右 I/K）で、パッドが動く。離すと戻る', async () => {
    const { container } = await loaded()
    const knob = (id: string) => (container.querySelector(`#${id} .knob`) as HTMLElement).style.top
    expect(knob('padL')).toBe('50%')
    act(() => { fireEvent.keyDown(window, { key: 'w' }); fireEvent.keyDown(window, { key: 'k' }) })
    expect(knob('padL')).toBe('12%') // 前進
    expect(knob('padR')).toBe('88%') // 後退
    act(() => { fireEvent.keyUp(window, { key: 'w' }); fireEvent.keyUp(window, { key: 'k' }) })
    expect(knob('padL')).toBe('50%')
    expect(knob('padR')).toBe('50%')
  })

  it('選んだコースのリモコン遊びのデータを、ダウンロードできる（#290）', async () => {
    const { container } = await loaded()
    const btn = container.querySelector('#remote-play-download') as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    expect(btn.textContent).toContain('箱')
    const create = vi.fn(() => 'blob:remote-play')
    const revoke = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(btn)
    expect(create).toHaveBeenCalledTimes(1)
    expect((create.mock.calls[0] as unknown[])[0]).toBeInstanceOf(Blob)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('toio-remote-play-box.json')
    expect(revoke).toHaveBeenCalledWith('blob:remote-play')
  })

  it('読み込めないときは、メッセージを出す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch(true)
    const { container } = render(<Play />)
    await waitFor(() => expect(container.querySelector('#msg')?.textContent).toContain('読み込めませんでした'))
  })
})
