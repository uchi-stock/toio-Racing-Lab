import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountMenu, RequireLogin } from './LoginButton'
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
const page = () => <><AccountMenu /><RequireLogin what="手動運転"><div id="game">ゲーム</div></RequireLogin></>

beforeEach(() => { localStorage.clear(); renderButton.mockClear(); fakeGoogle() })
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); delete window.google })

describe('ログインの設定が無いとき（ローカル開発・テスト）', () => {
  it('何も出さず、中身は、そのまま使える', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '') // ビルドの環境に左右されない
    vi.stubEnv('VITE_API_URL', '')
    const { container } = render(page())
    expect(container.querySelector('#account')).toBeNull()
    expect(container.querySelector('#login-required')).toBeNull()
    expect(container.querySelector('#game')).not.toBeNull()
  })
})

describe('ログインの設定があるとき', () => {
  beforeEach(configure)

  it('ログイン前: 中身を出さず、案内の中にGoogleボタンを直接出す。入口には「ログイン」の文字が付く（#488）', async () => {
    const { container } = render(page())
    expect(container.querySelector('#game')).toBeNull()
    expect(container.querySelector('#login-required')?.textContent).toContain('手動運転は、ログイン後に使えます')
    expect(container.querySelector('#login-required')?.textContent).not.toContain('左上の人アイコン')
    const icon = container.querySelector('#account-icon') as HTMLButtonElement
    expect(icon.getAttribute('aria-label')).toBe('ログイン')
    expect(icon.querySelector('svg')).not.toBeNull() // 人アイコン
    expect(icon.querySelector('.account-login-label')?.textContent).toBe('ログイン') // 文字で、未ログインと分かる（#488）
    expect(icon.querySelector('.login-dot')).toBeNull() // 緑のドットは、ログイン後だけ
    // 案内の中に、そのまま押せるGoogleボタンがある（#488）
    expect(container.querySelector('#login-required #google-button-required')).not.toBeNull()
    await waitFor(() => expect(renderButton).toHaveBeenCalledTimes(1))
    expect(container.querySelector('#google-button')).toBeNull() // メニューのボタンは、タップするまでは開かない
    fireEvent.click(icon)
    expect(container.querySelector('#account-menu')?.textContent).toContain('ログインすると、手動運転と学習ができます')
    await waitFor(() => expect(renderButton).toHaveBeenCalledTimes(2))
    expect(container.querySelectorAll('#google-button')).toHaveLength(1) // idは、案内側と重ならない
    expect(container.querySelectorAll('#google-button-required')).toHaveLength(1)
  })

  it('Googleのログインが終わると、APIでセッションに交換し、中身が使えるようになる（ログアウトで、戻る）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ session_token: 's', expires_at: Date.now() / 1000 + 3600, user_id: 'google:1' }) }) as Response))
    const { container } = render(page())
    fireEvent.click(container.querySelector('#account-icon') as HTMLElement)
    await waitFor(() => expect(callback).not.toBeNull())
    await act(async () => { callback!({ credential: 'google-id-token' }) })
    await waitFor(() => expect(container.querySelector('#game')).not.toBeNull())
    expect(container.querySelector('#account-menu')).toBeNull() // ログインしたら、枠は閉じる
    expect(container.querySelector('#account-icon')).not.toBeNull()
    expect(readSession()?.userId).toBe('google:1')
    fireEvent.click(container.querySelector('#account-icon') as HTMLElement)
    fireEvent.click(container.querySelector('#logout') as HTMLElement)
    await waitFor(() => expect(container.querySelector('#game')).toBeNull())
    expect(readSession()).toBeNull()
  })

  it('交換に失敗したら、案内を出し、ログインはしない', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Googleのログインを確認できませんでした' }) }) as Response))
    const { container } = render(page())
    fireEvent.click(container.querySelector('#account-icon') as HTMLElement)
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

  describe('アカウントのアイコン（#169）', () => {
    const login = () => saveSession({ token: 't', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1' })
    const icon = (c: HTMLElement) => c.querySelector('#account-icon') as HTMLButtonElement

    it('ログイン前は「ログイン」の文字、ログイン後は緑のドットで状態が分かる。ログアウトは、押すまで出ない（#430・#488）', () => {
      const before = render(page()).container
      expect(icon(before).getAttribute('aria-label')).toBe('ログイン')
      expect(before.querySelector('#account-icon svg')).not.toBeNull()
      expect(before.querySelector('.account-login-label')?.textContent).toBe('ログイン')
      expect(before.querySelector('.login-dot')).toBeNull()
      cleanup()
      login()
      const { container } = render(page())
      expect(icon(container)).not.toBeNull()
      expect(icon(container).getAttribute('aria-label')).toBe('アカウント（ログイン中）') // 読み上げ用の名前
      expect(container.querySelector('.account-login-label')).toBeNull() // 「ログイン」の文字は消える
      expect(container.querySelector('#account-icon .login-dot')).not.toBeNull() // 写真が無くても、緑のドットで分かる（#488）
      expect(icon(container).getAttribute('aria-expanded')).toBe('false')
      expect(container.querySelector('#logout')).toBeNull()
      expect(container.querySelector('#google-button')).toBeNull()
    })

    it('写真が無いときは、汎用の人型の図。氏名・メールは、画面に出さない', () => {
      login()
      const { container } = render(page())
      expect(container.querySelector('#account img')).toBeNull()
      expect(container.querySelector('#account svg')).not.toBeNull()
      expect(container.querySelector('#account')?.textContent).toBe('') // 文字は、出さない（名前も、メールも）
    })

    it('写真があるときは、アイコンが、Googleの写真になる。読み込めなければ、汎用の人型に戻る（#273）', () => {
      saveSession({ token: 't', expiresAt: Date.now() / 1000 + 3600, userId: 'google:1', picture: 'https://lh3.googleusercontent.com/a/test-photo' })
      const { container } = render(page())
      const img = container.querySelector('#account-icon img') as HTMLImageElement
      expect(img.getAttribute('src')).toBe('https://lh3.googleusercontent.com/a/test-photo')
      expect(img.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(container.querySelector('#account-icon svg')).toBeNull()
      fireEvent.error(img) // 読み込みに失敗
      expect(container.querySelector('#account-icon img')).toBeNull()
      expect(container.querySelector('#account-icon svg')).not.toBeNull()
      expect(container.querySelector('#account')?.textContent).toBe('') // 名前・メールは、出さない
    })

    it('押すと、ログアウトが開き、もう一度押すと、閉じる', () => {
      login()
      const { container } = render(page())
      fireEvent.click(icon(container))
      expect(container.querySelector('#account-menu')?.getAttribute('role')).toBe('menu')
      expect(container.querySelector('#logout')?.textContent).toBe('ログアウト')
      expect(icon(container).getAttribute('aria-expanded')).toBe('true')
      fireEvent.click(icon(container))
      expect(container.querySelector('#logout')).toBeNull()
    })

    it('枠の外を押す・Escapeで閉じる（Escapeでは、アイコンへフォーカスが戻る）。枠の中を押しても、閉じない', () => {
      login()
      const { container } = render(page())
      fireEvent.click(icon(container))
      fireEvent.pointerDown(container.querySelector('#account-menu') as HTMLElement)
      expect(container.querySelector('#logout')).not.toBeNull() // 枠の中
      fireEvent.pointerDown(document.body)
      expect(container.querySelector('#logout')).toBeNull() // 枠の外
      fireEvent.click(icon(container))
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(container.querySelector('#logout')).toBeNull()
      expect(document.activeElement).toBe(icon(container))
    })

    it('ログアウトすると、枠が閉じ、ログイン前の表示に戻る（再びログインしても、枠は閉じたまま）', () => {
      login()
      const { container } = render(page())
      fireEvent.click(icon(container))
      fireEvent.click(container.querySelector('#logout') as HTMLElement)
      expect(readSession()).toBeNull()
      expect(icon(container).getAttribute('aria-label')).toBe('ログイン') // ログアウト後は、人アイコンに戻る（#430）
      expect(container.querySelector('#account-icon svg')).not.toBeNull()
      expect(container.querySelector('.account-login-label')?.textContent).toBe('ログイン') // 文字が戻る（#488）
      expect(container.querySelector('.login-dot')).toBeNull() // ドットは消える
      act(() => login())
      expect(container.querySelector('#account-icon')).not.toBeNull()
      expect(container.querySelector('#logout')).toBeNull()
    })
  })

  it('Googleの部品を読み込めないときは、その旨を出す', async () => {
    delete window.google
    vi.spyOn(document.head, 'appendChild').mockImplementation(((el: HTMLScriptElement) => { queueMicrotask(() => el.onerror?.(new Event('error'))); return el }) as never)
    const { container } = render(page())
    fireEvent.click(container.querySelector('#account-icon') as HTMLElement)
    await waitFor(() => expect(container.textContent).toContain('Googleのログインを読み込めませんでした'))
  })
})
