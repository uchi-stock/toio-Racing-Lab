import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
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
export function GoogleLoginButton({ id = 'google-button' }: { id?: string } = {}) {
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
      <div ref={ref} id={id} />
      {unavailable && <div className="info">Googleのログインを読み込めませんでした。通信を確認してください。</div>}
      {error && <div className="login-error" role="alert">{error}</div>}
    </div>
  )
}

/** 汎用の人型のアイコン。利用者の写真・氏名・メールは、使わない（個人情報を、画面にも出さない。#169） */
function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z" fill="currentColor" />
    </svg>
  )
}

/**
 * アカウント。見出しと同じ行の左に、アイコンを出す。ログイン後は写真（無ければ人型）に緑のドットを付け、押すとログアウトが開く（#169・#488）。
 * ログイン前は人アイコンに「ログイン」の文字を添え、押すとログインが開く（#430・#488）。状態が一目で分かるようにする。
 * 枠の外を押す・Escape・ログイン・ログアウトで、閉じる。外を押す判定は、iOS Safariでも届く pointerdown を使う。
 */
/** アイコンの中身。Googleの写真があれば写真、無い・読めないときは、汎用の人型（#273） */
function AccountImage({ picture }: { picture?: string }) {
  const [failedFor, setFailedFor] = useState<string | undefined>() // 読み込めなかった写真の場所（別の写真に変われば、もう一度試す）
  if (!picture || failedFor === picture) return <PersonIcon />
  return <img className="account-photo" src={picture} alt="" referrerPolicy="no-referrer" onError={() => setFailedFor(picture)} />
}

export function AccountMenu() {
  const session = useSession()
  const [openFor, setOpenFor] = useState<string | null>(null) // 開いたときのセッション。ログイン・ログアウトしたら、枠は閉じる
  const open = openFor !== null && openFor === (session?.token ?? '')
  const setOpen = useCallback((v: boolean) => setOpenFor(v ? (session?.token ?? '') : null), [session?.token])
  const root = useRef<HTMLDivElement>(null)
  const icon = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      icon.current?.focus() // 閉じたら、アイコンへ、フォーカスを戻す
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, setOpen])

  if (!authConfig()) return null
  // ログイン前は「ログイン」の文字付き、ログイン後は緑のドット付き（#488）。タップで、ログイン／ログアウトが開く
  return (
    <div className="account" id="account" ref={root}>
      <button
        type="button" id="account-icon" className={session ? 'account-icon' : 'account-icon account-login'} ref={icon}
        aria-label={session ? 'アカウント（ログイン中）' : 'ログイン'} aria-haspopup="menu" aria-expanded={open} aria-controls="account-menu"
        onClick={() => setOpen(!open)}
      >
        {session ? <AccountImage picture={session.picture} /> : <><PersonIcon /><span className="account-login-label">ログイン</span></>}
        {session && <span className="login-dot" aria-hidden="true" />}
      </button>
      {open && (session ? (
        <div className="account-menu" id="account-menu" role="menu">
          <button type="button" id="logout" role="menuitem" onClick={() => { setOpen(false); clearSession() }}>ログアウト</button>
        </div>
      ) : (
        <div className="account-menu login-menu" id="account-menu" role="menu">
          <span className="login-state">ログインすると、手動運転と学習ができます</span>
          <GoogleLoginButton />
        </div>
      ))}
    </div>
  )
}

/** ログインが要る画面を包む。ログイン前は、案内の中にGoogleログインボタンを直接出す（#488）。設定が無いときは、そのまま出す。 */
export function RequireLogin({ what, children }: { what: string; children: React.ReactNode }) {
  const session = useSession()
  if (!authConfig() || session) return <>{children}</>
  return (
    <div id="login-required" className="login-required">
      <h2>ログインが必要です</h2>
      <div className="info">{what}は、ログイン後に使えます。下のボタンから、ログインしてください。ログイン前は、学習済みモデルの再生と、結果の閲覧ができます。</div>
      <GoogleLoginButton id="google-button-required" />
    </div>
  )
}
