import { useEffect, useRef, useState } from 'react'
import { accountRequest, AccountError, type AccountMobility, type Session } from './account-api'
import { MobilityProfileEditor, profileLabel } from './MobilityProfileEditor'

export function AccountMobilityPanel({ session, startSetup, onSaved, pending, setPending, refreshSession, close, logout }: {
  onSaved: () => void
  session: Session
  startSetup: boolean
  pending: boolean
  setPending: (pending: boolean) => void
  refreshSession: () => void
  close: () => void
  logout: () => void
}) {
  const [profile, setProfile] = useState<AccountMobility | null>()
  const [editing, setEditing] = useState(false)
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const saveRequest = useRef<AbortController | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const restoreEditFocus = useRef(false)

  useEffect(() => {
    const request = new AbortController()
    void accountRequest<AccountMobility | null>('profile', {
      signal: request.signal,
      headers: { 'X-CSRF-Token': session.csrf_token },
    }).then(result => {
      if (request.signal.aborted) return
      setProfile(result)
      setEditing(!result && startSetup)
    }).catch(error => {
      if (request.signal.aborted) return
      if (error instanceof AccountError && (error.status === 401 || error.status === 403)) refreshSession()
      setMessage('Could not load your mobility profile. Try again.')
    })
    return () => {
      request.abort()
      saveRequest.current?.abort()
    }
  }, [attempt, refreshSession, session, startSetup])

  useEffect(() => {
    if (!editing && restoreEditFocus.current) {
      editButton.current?.focus()
      restoreEditFocus.current = false
    }
  }, [editing])

  async function save(value: AccountMobility) {
    if (pending) return
    const request = new AbortController()
    saveRequest.current = request
    setPending(true)
    setMessage('')
    try {
      const savedProfile = await accountRequest<AccountMobility>('profile', {
        method: 'PUT',
        signal: request.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf_token },
        body: JSON.stringify(value),
      })
      if (request.signal.aborted) return
      setProfile(savedProfile)
      onSaved()
      restoreEditFocus.current = true
      setEditing(false)
      setSaved(true)
    } catch (error) {
      if (request.signal.aborted) return
      if (error instanceof AccountError && (error.status === 401 || error.status === 403)) refreshSession()
      setMessage(error instanceof AccountError ? error.message : 'Could not save your mobility profile. Try again.')
    } finally {
      if (!request.signal.aborted) setPending(false)
    }
  }

  return <>
    {editing && profile !== undefined ? <MobilityProfileEditor current={profile} busy={pending} save={save}
      cancel={() => {
        restoreEditFocus.current = Boolean(profile)
        setEditing(false)
        setMessage('')
        if (!profile) close()
      }} /> : <>
      {profile === undefined && !message && <p role="status">Loading mobility profile…</p>}
      {profile === undefined && message && <button className="account-secondary" onClick={() => {
        setMessage('')
        setAttempt(value => value + 1)
      }}>Retry loading profile</button>}
      {profile !== undefined && <div className="account-profile-summary">
        <h3>Mobility profile</h3>
        <p>{profile ? profileLabel(profile) : 'Set up your mobility profile when you have your measurements.'}</p>
        <button ref={editButton} disabled={pending} className="primary-button" onClick={() => {
          setSaved(false)
          setMessage('')
          setEditing(true)
        }}>{profile ? 'Edit mobility profile' : 'Set up mobility profile'}</button>
        {saved && <p role="status">Mobility profile saved.</p>}
      </div>}
      <div className="account-actions">
        <button className="account-secondary" disabled={pending} onClick={close}>Back to navigation</button>
        <button className="account-secondary" disabled={pending} onClick={logout}>{pending ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </>}
    {message && <p className="account-message" role="alert">{message}</p>}
  </>
}
