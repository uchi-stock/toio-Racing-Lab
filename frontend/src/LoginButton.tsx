import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AUTH_EVENT, authConfig, clearSession, exchangeGoogleToken, loadGoogleId, readSession, saveSession, type Session } from './lib/auth'

// 同じ内容を返すように、文字で比べる（readSession は毎回、新しい物を返すため）
let cache: { key: string; value: Session | null } = { key: '', value: null }
function snapshot(): Session | null {
  const s = readSession()
  const key = s ? `${s.token}|${s.expiresAt}` : ''
  if (key !== cache.key) cache = { key, value: s }
  return cache.value
}
function subscribe(cb: () => void) {
  window.addEventListener(AUTH_EVENT, cb)
  window.addEventListener('storage', cb) // ほかのタブでのログイン・ログアウト
  return () => {
    window.removeEventListener(AUTH_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

/** ログイン中のセッション（無ければ null）。 */
export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, snapshot, () => null)
}

/** 「Googleでログイン」のボタン。押すと、Googleの画面が開き、戻ると、ログインが終わる。 */
export function GoogleLoginButton() {
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const config = authConfig()

  useEffect(() => {
    if (!config) return
    let alive = true
    loadGoogleId()
      .then((id) => {
        if (!alive || !ref.current) return
        id.initialize({
          client_id: config.clientId,
          callback: ({ credential }) => {
            if (!credential) return setError('ログインできませんでした')
            setError('')
            exchangeGoogleToken(credential, config.apiUrl).then(saveSession, (e: Error) => setError(e.message))
          },
        })
        id.renderButton(ref.current, { theme: 'filled_black', size: 'large', text: 'signin_with', locale: 'ja', shape: 'pill' })
      })
      .catch(() => alive && setUnavailable(true))
    return () => {
      alive = false
    }
  }, [config?.clientId, config?.apiUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!config) return null
  return (
    <div className="login-button">
      <div ref={ref} id="google-button" />
      {unavailable && <div className="info">Googleのログインを読み込めませんでした。通信を確認してください。</div>}
      {error && <div className="login-error" role="alert">{error}</div>}
    </div>
  )
}

/** 見出しの下の、ログインの状態とボタン（全ての画面にある、ログインの入口）。設定が無いとき（ローカル開発など）は、何も出さない。 */
export function LoginArea() {
  const session = useSession()
  if (!authConfig()) return null
  return (
    <div id="login-area" className="login-area">
      {session ? (
        <>
          <span className="login-state">ログイン中</span>
          <button type="button" id="logout" onClick={clearSession}>ログアウト</button>
        </>
      ) : (
        <>
          <span className="login-state">ログインすると、手動運転と学習ができます</span>
          <GoogleLoginButton />
        </>
      )}
    </div>
  )
}

/** ログインが要る画面を包む。ログイン前は、案内だけを出す（ログインのボタンは、見出しの下にある）。設定が無いときは、そのまま出す。 */
export function RequireLogin({ what, children }: { what: string; children: React.ReactNode }) {
  const session = useSession()
  if (!authConfig() || session) return <>{children}</>
  return (
    <div id="login-required" className="login-required">
      <h2>ログインが必要です</h2>
      <div className="info">{what}は、ログイン後に使えます。上の「Googleでログイン」を押してください。ログイン前は、学習済みモデルの再生と、結果の閲覧ができます。</div>
    </div>
  )
}
