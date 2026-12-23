import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginArea, RequireLogin } from './LoginButton'
import { readSession, saveSession } from './lib/auth'

type Cb = (r: { credential?: string }) => void
let callback: Cb | null = null
const renderButton = vi.fn()

function fakeGoogle() {
  callback = null
  window.google = { accounts: { id: { initialize: vi.fn((o: { callback: Cb }) => { callback = o.callback }), renderButton } } }
}
const configure = () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-id')
  vi.stubEnv('VITE_API_URL', 'https://api.example')
}
const page = () => <><LoginArea /><RequireLogin what="手動運転"><div id="game">ゲーム</div></RequireLogin></>

beforeEach(() => { localStorage.clear(); renderButton.mockClear(); fakeGoogle() })
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); delete window.google })

describe('ログインの設定が無いとき（ローカル開発・テスト）', () => {
  it('何も出さず、中身は、そのまま使える', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '') // ビルドの環境に左右されない
    vi.stubEnv('VITE_API_URL', '')
    const { container } = render(page())
    expect(container.querySelector('#login-area')).toBeNull()
    expect(container.querySelector('#login-required')).toBeNull()
    expect(container.querySelector('#game')).not.toBeNull()
  })
})

describe('ログインの設定があるとき', () => {
  beforeEach(configure)

  it('ログイン前: 中身を出さず、案内を出す。ログインのボタンは、見出しの下の1つだけ', async () => {
    const { container } = render(page())
    expect(container.querySelector('#game')).toBeNull()
    expect(container.querySelector('#login-required')?.textContent).toContain('手動運転は、ログイン後に使えます')
    expect(container.querySelector('#login-area')?.textContent).toContain('ログインすると、手動運転と学習ができます')
    await waitFor(() => expect(renderButton).toHaveBeenCalledTimes(1))
    expect(container.querySelectorAll('#google-button')).toHaveLength(1)
  })

  it('Googleのログインが終わると、APIでセッションに交換し、中身が使えるようになる（ログアウトで、戻る）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ session_token: 's', expires_at: Date.now() / 1000 + 3600, user_id: 'google:1' }) }) as Response))
    const { container } = render(page())
    await waitFor(() => expect(callback).not.toBeNull())
    await act(async () => { callback!({ credential: 'google-id-token' }) })
    await waitFor(() => expect(container.querySelector('#game')).not.toBeNull())
    expect(container.querySelector('#login-area')?.textContent).toContain('ログイン中')
    expect(readSession()?.userId).toBe('google:1')
    fireEvent.click(container.querySelector('#logout') as HTMLElement)
    await waitFor(() => expect(container.querySelector('#game')).toBeNull())
    expect(readSession()).toBeNull()
  })

  it('交換に失敗したら、案内を出し、ログインはしない', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Googleのログインを確認できませんでした' }) }) as Response))
    const { container } = render(page())
    await waitFor(() => expect(callback).not.toBeNull())
    await act(async () => { callback!({ credential: 'bad' }) })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('確認できませんでした'))
    expect(container.querySelector('#game')).toBeNull()
    expect(readSession()).toBeNull()
  })

  it('ログイン済み（期限内）なら、はじめから中身が使える。期限が切れたセッションは、ログイン前の扱い', () => {
    saveSession({ token: 't', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' })
    expect(render(page()).container.querySelector('#game')).not.toBeNull()
    cleanup()
    saveSession({ token: 't', expiresAt: Date.now() / 1000 - 10, userId: 'google:1' })
    expect(render(page()).container.querySelector('#game')).toBeNull()
  })

  it('Googleの部品を読み込めないときは、その旨を出す', async () => {
    delete window.google
    vi.spyOn(document.head, 'appendChild').mockImplementation(((el: HTMLScriptElement) => { queueMicrotask(() => el.onerror?.(new Event('error'))); return el }) as never)
    const { container } = render(page())
    await waitFor(() => expect(container.textContent).toContain('Googleのログインを読み込めませんでした'))
  })
})
