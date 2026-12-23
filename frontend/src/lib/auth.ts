// ログイン（#55）。GoogleのIDトークンを、APIに渡し、セッショントークンに交換する。
// 設定（クライアントIDとAPIのURL）が無いとき（ローカル開発・テスト）は、ログインの仕組みを出さず、誰でも全て使える。
// 画面（手動運転）の「ログインが要る」は、見た目の案内。学習の依頼など、費用が出る操作は、API（サーバー側）が、セッションを検証して守る。

export const SESSION_KEY = 'toio-session'
export const AUTH_EVENT = 'toio-auth'

export interface Session {
  token: string
  expiresAt: number // UNIX秒
  userId: string
  /** Googleの写真の場所（端末の中だけ。サーバーには保存しない。#273）。無いときは、汎用のアイコン */
  picture?: string
}

export interface AuthConfig {
  clientId: string
  apiUrl: string
}

/** ビルド時の設定。両方そろっているときだけ、ログインを使う。末尾の「/」は、取り除く。 */
/** 末尾のスラッシュを、全て外す（正規表現にしない。長い入力で、遅くならないように） */
const trimTrailingSlashes = (url: string) => {
  let end = url.length
  while (end > 0 && url[end - 1] === '/') end -= 1
  return url.slice(0, end)
}

export function authConfig(): AuthConfig | null {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
  const apiUrl = trimTrailingSlashes((import.meta.env.VITE_API_URL ?? '').trim())
  return clientId && apiUrl ? { clientId, apiUrl } : null
}

export function readSession(nowSec: number = Date.now() / 1000): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Partial<Session>
    if (typeof s.token !== 'string' || !s.token || typeof s.userId !== 'string' || typeof s.expiresAt !== 'number') return null
    if (!isGooglePhoto(s.picture)) delete s.picture // 保存された値も、確かめてから使う
    return s.expiresAt > nowSec ? (s as Session) : null // 期限が切れたら、ログインしていない扱い
  } catch {
    return null
  }
}

const notify = () => window.dispatchEvent(new Event(AUTH_EVENT))

export function saveSession(s: Session): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(s))
  notify()
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY)
  notify()
}

/** 写真の場所として使ってよいか（https の Google の画像のサーバー）。サーバーも確かめているが、画面でも守る */
export function isGooglePhoto(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 500) return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname.endsWith('.googleusercontent.com') && !u.username && !u.password
  } catch {
    return false
  }
}

/** GoogleのIDトークンを、セッションに交換する。失敗は、Error（メッセージは、そのまま利用者へ見せてよい）。 */
export async function exchangeGoogleToken(idToken: string, apiUrl: string, fetchFn: typeof fetch = fetch): Promise<Session> {
  let res: Response
  try {
    res = await fetchFn(`${apiUrl}/auth/session`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}` } })
  } catch {
    throw new Error('通信できませんでした。電波の良い場所で、もう一度お試しください')
  }
  const body = (await res.json().catch(() => ({}))) as { session_token?: string; expires_at?: number; user_id?: string; picture?: string; error?: string }
  if (!res.ok || !body.session_token || typeof body.expires_at !== 'number' || !body.user_id) {
    throw new Error(body.error || 'ログインできませんでした')
  }
  const session: Session = { token: body.session_token, expiresAt: body.expires_at, userId: body.user_id }
  if (isGooglePhoto(body.picture)) session.picture = body.picture
  return session
}

interface GoogleId {
  initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; auto_select?: boolean }) => void
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

let gisPromise: Promise<GoogleId> | null = null

/** Googleのログインの部品（Google Identity Services）を、必要になったときだけ読み込む。 */
export function loadGoogleId(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  gisPromise ??= new Promise<GoogleId>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('gsi')))
    s.onerror = () => reject(new Error('gsi'))
    document.head.appendChild(s)
  }).catch((e) => {
    gisPromise = null // 次に、もう一度試せるようにする
    throw e
  })
  return gisPromise
}
