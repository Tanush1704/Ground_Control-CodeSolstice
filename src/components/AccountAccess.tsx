import { useEffect, useRef, useState, type FormEvent } from 'react'
import { UserRound, X } from 'lucide-react'
import './account-access.css'

type Session = { email: string; expires_at: number; csrf_token: string }
type View = 'login' | 'register' | 'account'

class AccountError extends Error {
  constructor(readonly status: number, detail: string) { super(detail) }
}

async function accountRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api/account/' + path, {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-GroundControl-Request': 'account', ...options.headers },
  })
  if (response.status === 204) return undefined as T
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new AccountError(response.status, typeof body?.detail === 'string' ? body.detail : 'Account service is unavailable. Try again.')
  }
  return response.json()
}

export function AccountAccess() {
  const [session, setSession] = useState<Session | null>(null)
  const [view, setView] = useState<View>('login')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const accountChanged = useRef(false)
  const register = view === 'register'

  useEffect(() => {
    const controller = new AbortController()
    void accountRequest<Session>('session', { signal: controller.signal }).then(restored => {
      if (!controller.signal.aborted && !accountChanged.current) {
        setSession(restored)
        if (dialog.current?.open) setView('account')
      }
    }).catch(() => { /* The simulator is available when the account API is offline. */ })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!session) return
    const expire = () => {
      setSession(null)
      setView('login')
      setMessage('Your session expired. Sign in again to access your account.')
    }
    const timer = window.setTimeout(expire, Math.max(0, session.expires_at * 1000 - Date.now()))
    return () => window.clearTimeout(timer)
  }, [session])

  function open() {
    setView(session ? 'account' : 'login')
    setMessage('')
    dialog.current?.showModal()
    title.current?.focus()
  }

  function changeView(next: View) {
    setMessage('')
    setView(next)
    title.current?.focus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    accountChanged.current = true
    setPending(true)
    setMessage('')
    try {
      const next = await accountRequest<Session>(register ? 'register' : 'login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: data.get('email'), password: data.get('password') }),
      })
      form.reset()
      setSession(next)
      changeView('account')
    } catch (error) {
      setMessage(error instanceof AccountError ? error.message : 'Could not reach the account service. Try again.')
    } finally {
      setPending(false)
    }
  }

  async function signOut() {
    if (!session) return
    setPending(true)
    setMessage('')
    try {
      await accountRequest<void>('logout', { method: 'POST', headers: { 'X-CSRF-Token': session.csrf_token } })
    } catch (error) {
      if (!(error instanceof AccountError) || error.status !== 401) {
        setMessage(error instanceof AccountError ? error.message : 'Could not reach the account service. Try again.')
        return
      }
    } finally {
      setPending(false)
    }
    setSession(null)
    dialog.current?.close()
  }

  return <>
    <button ref={opener} className="demo-button account-entry" onClick={open}>
      <UserRound size={16} aria-hidden="true" /><span>{session ? 'Account' : 'Sign in'}</span>
    </button>
    <dialog ref={dialog} className="account-dialog" aria-labelledby="account-title" aria-describedby="account-description"
      onCancel={event => { if (pending) event.preventDefault() }}
      onClose={() => {
        dialog.current?.querySelector('form')?.reset()
        setView('login')
        setMessage('')
        opener.current?.focus()
      }}>
      <div className="account-dialog-heading">
        <h2 id="account-title" ref={title} tabIndex={-1}>{view === 'account' ? 'Your account' : register ? 'Create your account' : 'Sign in to GroundControl'}</h2>
        <button className="account-close" type="button" aria-label="Close account dialog" disabled={pending}
          onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </div>
      <p id="account-description">{view === 'account' && session
        ? <>Signed in as <strong>{session.email}</strong></>
        : 'You can use the simulator as a guest at any time.'}</p>
      {view === 'account' && session ? <div className="account-actions">
        <button className="primary-button" disabled={pending} onClick={() => dialog.current?.close()}>Back to simulator</button>
        <button className="account-secondary" disabled={pending} onClick={() => void signOut()}>{pending ? 'Signing out…' : 'Sign out'}</button>
      </div> : <>
        <form key={view} id="account-form" onSubmit={submit} aria-busy={pending}>
          <label htmlFor="account-email">Email address</label>
          <input id="account-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
            maxLength={254} required readOnly={pending} />
          <label htmlFor="account-password">Password</label>
          <input id="account-password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
            minLength={register ? 12 : undefined} maxLength={128} required readOnly={pending}
            aria-describedby={register ? 'account-password-help' : undefined} />
          {register && <small id="account-password-help">Use at least 12 characters.</small>}
        </form>
        <div className="account-actions">
          <button form="account-form" type="submit" className="primary-button" disabled={pending}>
            {pending ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
          </button>
          <button className="account-secondary" disabled={pending} onClick={() => dialog.current?.close()}>Continue as guest</button>
        </div>
        <button className="account-switch" disabled={pending} onClick={() => changeView(register ? 'login' : 'register')}>
          {register ? 'Already have an account? Sign in' : 'New to GroundControl? Create an account'}
        </button>
      </>}
      <p className="account-message" role="alert">{message}</p>
    </dialog>
  </>
}
