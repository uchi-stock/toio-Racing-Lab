import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_KEY, authConfig, clearSession, exchangeGoogleToken, readSession, saveSession } from './auth'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllEnvs())

describe('authConfig', () => {
  it('クライアントIDとAPIのURLが、両方あるときだけ。末尾の「/」は取り除く', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', ' abc ')
    vi.stubEnv('VITE_API_URL', 'https://x.example/')
    expect(authConfig()).toEqual({ clientId: 'abc', apiUrl: 'https://x.example' })
  })
  it('どちらかが無ければ、ログインを使わない（ローカル開発・テスト）', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'abc')
    vi.stubEnv('VITE_API_URL', '')
    expect(authConfig()).toBeNull()
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
    vi.stubEnv('VITE_API_URL', 'https://x.example')
    expect(authConfig()).toBeNull()
  })
})

describe('セッションの保存', () => {
  const s = { token: 't', expiresAt: 2000, userId: 'google:1' }
  it('保存したセッションを読める。期限が切れたら、無い扱い', () => {
    saveSession(s)
    expect(readSession(1000)).toEqual(s)
    expect(readSession(2000)).toBeNull()
    expect(readSession(3000)).toBeNull()
  })
  it('壊れた内容・足りない項目は、無い扱い。ログアウトで消える', () => {
    localStorage.setItem(SESSION_KEY, '{not json')
    expect(readSession()).toBeNull()
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: '', expiresAt: 9e12, userId: 'u' }))
    expect(readSession()).toBeNull()
    saveSession({ ...s, expiresAt: 9e12 })
    expect(readSession()).not.toBeNull()
    clearSession()
    expect(readSession()).toBeNull()
  })
})

describe('exchangeGoogleToken', () => {
  const ok = (body: unknown, status = 200) => vi.fn(async () => ({ ok: status < 400, status, json: async () => body }) as Response)
  it('GoogleのIDトークンを、Authorizationで渡し、セッションを返す', async () => {
    const f = ok({ session_token: 's', expires_at: 5000, user_id: 'google:1' })
    expect(await exchangeGoogleToken('gtoken', 'https://x.example', f)).toEqual({ token: 's', expiresAt: 5000, userId: 'google:1' })
    expect(f).toHaveBeenCalledWith('https://x.example/auth/session', { method: 'POST', headers: { Authorization: 'Bearer gtoken' } })
  })
  it('断られたら、APIの案内文をそのまま出す。文が無ければ、決まった文', async () => {
    await expect(exchangeGoogleToken('x', 'https://x.example', ok({ error: 'Googleのログインを確認できませんでした' }, 401))).rejects.toThrow('Googleのログインを確認できませんでした')
    await expect(exchangeGoogleToken('x', 'https://x.example', ok({}, 500))).rejects.toThrow('ログインできませんでした')
  })
  it('成功でも、中身が足りなければ、失敗にする。通信できないときも、案内文', async () => {
    await expect(exchangeGoogleToken('x', 'https://x.example', ok({ session_token: 's' }))).rejects.toThrow('ログインできませんでした')
    const down = vi.fn(async () => { throw new TypeError('network') })
    await expect(exchangeGoogleToken('x', 'https://x.example', down as unknown as typeof fetch)).rejects.toThrow('通信できませんでした')
  })
})
