import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { UserRound, X } from 'lucide-react'
import { accountRequest, AccountError, type Session } from './account-api'
import { RouteExample } from './RouteExample'
import { Brand } from './Brand'
import { UserMode } from './UserMode'
import { useSimulator } from '../simulation/store'
import { guestModePath } from '../simulation/guestMode'
import { AccountMobilityPanel } from './AccountMobilityPanel'
import { useAccountProfiles } from './useAccountProfiles'
import './account-access.css'

type View = 'login' | 'register' | 'account'

export function AccountAccess() {
  const [session, setSession] = useState<Session | null>(null)
  const [view, setView] = useState<View>('login')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const signInButton = useRef<HTMLButtonElement>(null)
  const accountButton = useRef<HTMLButtonElement>(null)
  const [opened, setOpened] = useState(false)
  const [startCreate, setStartCreate] = useState(false)
  const sessionRef = useRef<Session | null>(null)
  const refreshVersion = useRef(0)
  const changingCredentials = useRef(false)
  const channel = useRef<BroadcastChannel | null>(null)
  const [restoring, setRestoring] = useState(true)
  const register = view === 'register'

  const replaceSession = useCallback((next: Session | null) => {
    if (sessionRef.current?.csrf_token === next?.csrf_token) return
    sessionRef.current = next
    setSession(next)
    setStartCreate(false)
    setPending(false)
    setMessage('')
    setView(next ? 'account' : 'login')
  }, [])

  const refreshSession = useCallback(() => {
    if (changingCredentials.current) return
    const version = ++refreshVersion.current
    void accountRequest<Session>('session').then(restored => {
      if (version === refreshVersion.current) replaceSession(restored)
    }).catch(error => {
      if (version === refreshVersion.current && error instanceof AccountError && error.status === 401) replaceSession(null)
    }).finally(() => {
      if (version === refreshVersion.current) setRestoring(false)
    })
  }, [replaceSession])

  const announceProfileChange = useCallback(() => channel.current?.postMessage('profile'), [])
  const profiles = useAccountProfiles(session, refreshSession, announceProfileChange)
  const reloadProfiles = profiles.reload

  useEffect(() => {
    refreshSession()
    function onPageVisible() {
      if (!document.hidden) {
        refreshSession()
        reloadProfiles()
      }
    }
    window.addEventListener('focus', onPageVisible)
    window.addEventListener('pageshow', onPageVisible)
    document.addEventListener('visibilitychange', onPageVisible)
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('groundcontrol-account-session')
      channel.current.onmessage = event => {
        if (event.data === 'profile') {
          // A stale editor must not overwrite an edit or deletion from another tab.
          dialog.current?.close()
          useSimulator.getState().pause()
          reloadProfiles()
          return
        }
        if (!changingCredentials.current && sessionRef.current) replaceSession(null)
        refreshSession()
      }
    }
    return () => {
      refreshVersion.current++
      window.removeEventListener('focus', onPageVisible)
      window.removeEventListener('pageshow', onPageVisible)
      document.removeEventListener('visibilitychange', onPageVisible)
      channel.current?.close()
      channel.current = null
    }
  }, [refreshSession, replaceSession, reloadProfiles])

  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(() => {
      replaceSession(null)
      setMessage('Your session expired. Sign in again to access your account.')
    }, Math.max(0, session.expires_at * 1000 - Date.now()))
    return () => window.clearTimeout(timer)
  }, [session, replaceSession])

  useEffect(() => {
    if (opened) title.current?.focus()
  }, [opened, view])

  function open(view: View, trigger?: HTMLElement, create = false) {
    opener.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    useSimulator.getState().pause()
    setStartCreate(create)
    profiles.clearError()
    setView(view)
    setMessage('')
    setOpened(true)
    dialog.current?.showModal()
    refreshSession()
  }

  function changeView(next: View) {
    setMessage('')
    setView(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    changingCredentials.current = true
    refreshVersion.current++
    setPending(true)
    setMessage('')
    try {
      const next = await accountRequest<Session>(register ? 'register' : 'login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: data.get('email'), password: data.get('password') }),
      })
      form.reset()
      replaceSession(next)
      channel.current?.postMessage('changed')
      dialog.current?.close()
    } catch (error) {
      setMessage(error instanceof AccountError ? error.message : 'Could not reach the account service. Try again.')
    } finally {
      changingCredentials.current = false
      setPending(false)
    }
  }

  async function signOut() {
    if (!session) return
    changingCredentials.current = true
    refreshVersion.current++
    setPending(true)
    setMessage('')
    try {
      await accountRequest<void>('logout', { method: 'POST', headers: { 'X-CSRF-Token': session.csrf_token } })
    } catch (error) {
      if (!(error instanceof AccountError) || error.status !== 401) {
        setMessage(error instanceof AccountError ? error.message : 'Could not reach the account service. Try again.')
        if (error instanceof AccountError && error.status === 403) {
          changingCredentials.current = false
          refreshSession()
        }
        return
      }
    } finally {
      changingCredentials.current = false
      setPending(false)
    }
    replaceSession(null)
    channel.current?.postMessage('changed')
    dialog.current?.close()
  }

  const dialogBusy = pending || profiles.busy
  return <>
    <header className="app-header">
      <div className="visitor-header">
        <Brand />
        {session && <>
          <a className="mode-link" href={guestModePath}>Guest Mode</a>
          <button ref={accountButton} aria-label="Account" className="demo-button account-entry"
            onClick={event => open('account', event.currentTarget)}>
            <UserRound size={16} aria-hidden="true" /><span>Account</span>
          </button>
        </>}
      </div>
    </header>
    {session ? <UserMode key={session.csrf_token} session={session} profiles={profiles} settings={() => open('account')}
          create={() => open('account', undefined, true)} accountOpen={opened} refreshSession={refreshSession} />
      : <main className="welcome workspace">
          <div>
            <h1>Navigation that adapts to you</h1>
            <p>Find indoor routes that fit your mobility needs, from doorway clearance to rest stops.</p>
            <div className="account-actions">
              <button ref={signInButton} className="primary-button" disabled={restoring}
                onClick={event => open('login', event.currentTarget)}>Sign in</button>
              <button className="demo-button" disabled={restoring}
                onClick={event => open('register', event.currentTarget)}>Create account</button>
              <a className="demo-button" href={guestModePath}>Continue as guest</a>
            </div>
          </div>
          <RouteExample />
        </main>}
    <dialog ref={dialog} className={view === 'account' ? 'account-dialog with-profile' : 'account-dialog'} aria-labelledby="account-title" aria-describedby="account-description"
      onCancel={event => { if (dialogBusy) event.preventDefault() }}
      onClose={() => {
        dialog.current?.querySelector('form')?.reset()
        setOpened(false)
        setStartCreate(false)
        profiles.clearError()
        setView(sessionRef.current ? 'account' : 'login')
        setMessage('')
        if (opener.current?.isConnected) opener.current.focus()
        else (accountButton.current ?? signInButton.current)?.focus()
      }}>
      <div className="account-dialog-heading">
        <h2 id="account-title" ref={title} tabIndex={-1}>{view === 'account' ? 'Your GroundControl account' : register ? 'Create your GroundControl account' : 'Sign in to GroundControl'}</h2>
        <button className="account-close" type="button" aria-label="Close account dialog" disabled={dialogBusy}
          onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </div>
      <p id="account-description">{view === 'account' && session
        ? <>Signed in as <strong>{session.email}</strong></>
        : 'You can use the simulator as a guest at any time.'}</p>
      {view === 'account' && session ? opened && <AccountMobilityPanel key={session.csrf_token}
        profiles={profiles} startCreate={startCreate} signingOut={pending}
        close={() => dialog.current?.close()} logout={() => void signOut()} /> : <>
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
          <button className="account-secondary" disabled={pending} onClick={() => location.assign(guestModePath)}>Continue as guest</button>
        </div>
        <button className="account-switch" disabled={pending} onClick={() => changeView(register ? 'login' : 'register')}>
          {register ? 'Already have an account? Sign in' : 'New to GroundControl? Create an account'}
        </button>
      </>}
      <p className="account-message" role="alert">{message}</p>
    </dialog>
  </>
}
