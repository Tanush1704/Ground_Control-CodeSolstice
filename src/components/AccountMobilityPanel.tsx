import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { MobilityProfileEditor } from './MobilityProfileEditor'
import type { AccountProfiles, SavedProfile } from './useAccountProfiles'

type Action = { kind: 'create' | 'clear' } | { kind: 'edit' | 'rename' | 'delete'; id: number }

export function AccountMobilityPanel({ profiles, startCreate, close, logout, signingOut }: {
  profiles: AccountProfiles
  startCreate: boolean
  close: () => void
  logout: () => void
  signingOut: boolean
}) {
  const { collection, busy, loading, loadError, actionError, reload, change, clearError } = profiles
  const [action, setAction] = useState<Action | null>(startCreate ? { kind: 'create' } : null)
  const [name, setName] = useState('')
  const [saved, setSaved] = useState('')
  const managementHeading = useRef<HTMLHeadingElement>(null)
  const actionHeading = useRef<HTMLHeadingElement>(null)
  const restoreFocus = useRef(false)
  const selected = action && 'id' in action ? collection?.profiles.find(profile => profile.id === action.id) : undefined
  const active = selected && collection?.active_id === selected.id
  const waiting = busy || loading || signingOut

  useEffect(() => {
    if (action) actionHeading.current?.focus()
    else if (restoreFocus.current) {
      managementHeading.current?.focus()
      restoreFocus.current = false
    }
  }, [action])

  function choose(next: Action, initialName = '') {
    clearError()
    setSaved('')
    setName(initialName)
    setAction(next)
  }

  function finish(message = '') {
    restoreFocus.current = true
    if (!message) clearError()
    setSaved(message)
    setAction(null)
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selected && name.trim() && await change('/' + selected.id, 'PATCH', { name: name.trim() })) finish('Profile renamed.')
  }

  async function duplicate(profile: SavedProfile) {
    clearError()
    setSaved('')
    if (await change(`/${profile.id}/duplicate`, 'POST')) setSaved('Profile duplicated.')
  }

  async function remove() {
    if (!action) return
    if (action.kind === 'clear' && await change('', 'DELETE')) finish('Mobility profiles and journey history cleared.')
    if (action.kind === 'delete' && selected && await change('/' + selected.id, 'DELETE')) finish('Mobility profile deleted.')
  }

  const editing = action?.kind === 'create' || (action?.kind === 'edit' && selected)
  return <>
    {loadError && <p role="alert">{loadError} <button className="account-secondary" onClick={reload}>Retry</button></p>}
    {!collection && !loadError && <p role="status">Loading mobility profiles…</p>}
    {collection && editing && <div className="profile-account-section">
      <h3 ref={actionHeading} tabIndex={-1}>{selected ? `Edit ${selected.name}` : 'Create a custom profile'}</h3>
      <MobilityProfileEditor key={selected?.id ?? 'new'} current={selected?.mobility ?? null} busy={waiting}
        cancel={() => finish()} save={async (mobility, newName) => {
          const applied = selected
            ? await change('/' + selected.id, 'PATCH', { mobility })
            : await change('', 'POST', { name: newName, mobility })
          if (applied) finish('Mobility profile saved.')
        }} />
    </div>}
    {collection && action?.kind === 'rename' && selected && <form className="profile-account-section" onSubmit={rename}>
      <h3 ref={actionHeading} tabIndex={-1}>{`Rename ${selected.name}`}</h3>
      <label htmlFor="profile-rename">Profile name</label>
      <input id="profile-rename" value={name} maxLength={60} required readOnly={waiting}
        onChange={event => setName(event.target.value)} />
      <div className="account-actions">
        <button className="primary-button" disabled={waiting || !name.trim()}>Save name</button>
        <button type="button" className="account-secondary" disabled={waiting} onClick={() => finish()}>Cancel</button>
      </div>
    </form>}
    {collection && (action?.kind === 'clear' || (action?.kind === 'delete' && selected)) && <section className="profile-account-section">
      <h3 ref={actionHeading} tabIndex={-1}>{action.kind === 'clear' ? 'Clear profiles and history?' : `Delete ${selected?.name}?`}</h3>
      <p>{action.kind === 'clear' ? 'Your saved mobility profiles and recent journeys will be removed. You can still sign in.'
        : active ? 'This ends the current route plan. You can choose or create another profile. Your recent journeys will be kept.'
          : 'Your other mobility profiles and recent journeys will be kept.'}</p>
      <div className="account-actions">
        <button type="button" className="profile-delete" disabled={waiting} onClick={() => void remove()}>
          {action.kind === 'clear' ? 'Clear profiles and history' : 'Delete profile'}
        </button>
        <button type="button" className="account-secondary" disabled={waiting} onClick={() => finish()}>Cancel</button>
      </div>
    </section>}
    {collection && (!action || ('id' in action && !selected)) && <>
      <section className="profile-account-section" aria-labelledby="manage-profiles">
        <div className="manage-profile-header">
          <h3 id="manage-profiles" ref={managementHeading} tabIndex={-1}>Mobility profiles</h3>
          <button className="account-secondary" disabled={waiting} onClick={() => choose({ kind: 'create' })}>
            <Plus size={16} aria-hidden="true" /> Create profile
          </button>
        </div>
        {!collection.profiles.length && <p>No profiles yet. Create one to start planning a journey.</p>}
        <ul className="profile-management-list">
          {collection.profiles.map(profile => <li key={profile.id}>
            <div className="profile-management-name">
              <strong>{profile.name}</strong>
              {collection.active_id === profile.id && <span>Active</span>}
            </div>
            <div className="profile-management-actions" role="group" aria-label={`Manage ${profile.name}`}>
              <button className="account-secondary" disabled={waiting} onClick={() => choose({ kind: 'edit', id: profile.id })}><Pencil size={14} aria-hidden="true" /> Edit</button>
              <button className="account-secondary" disabled={waiting} onClick={() => choose({ kind: 'rename', id: profile.id }, profile.name)}>Rename</button>
              <button className="account-secondary" disabled={waiting} onClick={() => void duplicate(profile)}><Copy size={14} aria-hidden="true" /> Duplicate</button>
              <button className="account-secondary" disabled={waiting} onClick={() => choose({ kind: 'delete', id: profile.id })}><Trash2 size={14} aria-hidden="true" /> Delete</button>
            </div>
          </li>)}
        </ul>
        {saved && <p role="status">{saved}</p>}
        <button className="account-switch" disabled={waiting} onClick={() => choose({ kind: 'clear' })}>Clear mobility profiles and journey history</button>
      </section>
      <div className="account-actions">
        <button className="account-secondary" disabled={waiting} onClick={close}>Back to navigation</button>
        <button className="account-secondary" disabled={waiting} onClick={logout}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </>}
    {actionError && <p className="account-message" role="alert">{actionError}</p>}
  </>
}
