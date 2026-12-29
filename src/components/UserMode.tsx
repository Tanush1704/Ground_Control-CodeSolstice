import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Camera, Clock, MapPin, Pause, Play, Settings2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { buildingHeaders, buildingId, getBuildings, switchBuilding, type BuildingSummary } from '../simulation/building'
import { landmarkLabel, landmarks } from '../simulation/checkpoints'
import { destinations, duration, featureById, mall, nodes, type CameraMode } from '../simulation/mall'
import { useSimulator } from '../simulation/store'
import { AccountError, accountRequest, type AccountMobility, type Session } from './account-api'
import { profileLabel } from './MobilityProfileEditor'
import { CommunityReports } from './CommunityReports'
import './user-mode.css'

const Scanner = lazy(() => import('./AccessibilityScanner'))
const Viewport = lazy(() => import('./Viewport'))

type Journey = {
  building_id: string; building_name: string; start: string; end: string; origin: string; destination: string
}
type Props = { session: Session; revision: number; settings: () => void; refreshSession: () => void }
const starts = Object.values(nodes).filter(node => node.destination || node.kind === 'entrance' || landmarks[node.id])
const place = (id: string) => nodes[id].label ? nodes[id].label + ' · ' + mall.floors.find(f => f.id === nodes[id].floor)?.label : landmarkLabel(id)

function PlaceSearch({ origin, value, change, disabled }: {
  origin?: boolean; value: string; change: (id: string) => void; disabled: boolean
}) {
  const choices = origin ? starts : destinations
  const label = origin ? 'Starting point' : 'Destination'
  const list = origin ? 'origins' : 'destinations'
  const [filter, setFilter] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const results = choices.filter(node => place(node.id).toLowerCase().includes((filter ?? '').trim().toLowerCase()))
  function choose(id: string) {
    change(id)
    setFilter(null)
  }
  return <div className="place-search">
    <label htmlFor={list + '-search'}>{label}</label>
    <input id={list + '-search'} type="search" role="combobox" aria-autocomplete="list" autoComplete="off"
      aria-expanded={filter !== null} aria-controls={list} disabled={disabled} placeholder={'Search ' + label.toLowerCase()}
      aria-activedescendant={filter !== null && results[cursor] ? list + '-' + results[cursor].id : undefined}
      value={filter ?? place(value)}
      onFocus={() => { setFilter(''); setCursor(0) }} onClick={() => { if (filter === null) { setFilter(''); setCursor(0) } }}
      onChange={event => { setFilter(event.target.value); setCursor(0) }}
      onBlur={() => setFilter(null)}
      onKeyDown={event => {
        if (event.key === 'Escape') { setFilter(null); return }
        if (event.key === 'Enter' && filter !== null && results[cursor]) {
          event.preventDefault()
          choose(results[cursor].id)
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          if (filter === null) setFilter('')
          const index = Math.max(0, Math.min(results.length - 1, cursor + (event.key === 'ArrowDown' ? 1 : -1)))
          setCursor(index)
          document.getElementById(list + '-' + results[index]?.id)?.scrollIntoView({ block: 'nearest' })
        }
      }} />
    <ul id={list} role="listbox" aria-label={label + ' choices'} hidden={filter === null}>
      {results.map((node, index) => <li key={node.id} id={list + '-' + node.id} role="option" aria-selected={cursor === index}
        onPointerDown={event => event.preventDefault()} onClick={() => choose(node.id)}>{place(node.id)}</li>)}
      {!results.length && <li role="presentation"><span role="status">No matching places</span></li>}
    </ul>
  </div>
}

function RouteSummary() {
  const { routes, notice, error, retry, loading, approachDistance, approachSeconds, communityError, index, offset } =
    useSimulator(useShallow(state => ({
      routes: state.routes, notice: state.notice, error: state.error, retry: state.retry, loading: state.loading,
      approachDistance: state.approachDistance, approachSeconds: state.approachSeconds, communityError: state.communityError,
      index: state.motion.index, offset: state.assessmentOffset,
    })))
  const route = routes?.accessible
  const backups = routes?.resilience?.failures.filter(item => item.last_use + offset >= index)
  return <div className="trip-summary">
    {communityError && <p role="alert">Report refresh failed. Conditions may have changed.</p>}
    {error ? <p role="alert">{error} <button className="resilience-button" onClick={retry}>Retry</button></p>
      : loading ? <p role="status">Checking your route…</p>
      : route ? <>
        <strong><Clock size={17} /> {duration((route.duration_seconds ?? 0) + approachSeconds)} · {(route.distance + approachDistance).toFixed(1)} m</strong>
        {route.rests?.map(rest => <p key={rest.index}>Rest at {featureById[rest.feature].label} for {duration(rest.seconds)}.</p>)}
        <p role="status">{notice || routes.explanation}</p>
        {!!backups?.length && <details>
          <summary>Route details and backups</summary>
          <p>{routes.resilience?.rationale}</p>
          {backups.map(item => {
            const check = item.checks.find(check => check.index + offset >= index)
            const alternatives = check?.recovery_features.filter(id => id !== item.id && ['elevator', 'rest', 'ramp'].includes(featureById[id]?.type))
            return <p key={item.id}><b>{item.label}</b> · {item.single_point ? 'No backup at some points.' : 'Backup available.'}
              {check?.reason || alternatives?.length ? ' ' + (check?.reason || 'Alternative via ' + alternatives?.map(id => featureById[id].label).join(', ')) : ''}</p>
          })}
        </details>}
      </> : <div role="alert">
        <strong>No verified route found</strong>
        <p>{notice || routes?.explanation || 'Pause somewhere safe. Confirm your landmark or ask someone nearby for assistance.'}</p>
        {routes?.uncertain_alternative && <p>An alternative depends on uncertain conditions. Guidance is paused.</p>}
      </div>}
    {!!routes?.exclusions?.length && <details><summary>What limits this route?</summary>
      {routes.exclusions.map((item, i) => <p key={i}><b>{item.name}</b> {item.detail}</p>)}
    </details>}
  </div>
}

function PersonalJourney({ profile, settings, session, refreshSession }: Omit<Props, 'revision'> & { profile: AccountMobility }) {
  const { start, end, status, loading, error, play, select, pause, canStart } = useSimulator(useShallow(state => ({
    start: state.start, end: state.end, status: state.status, loading: state.loading, error: state.error, play: state.play,
    select: state.select, pause: state.pause,
    canStart: Boolean(state.routes?.accessible) && !state.evidenceBusy && !state.recoveryBusy && !state.recoveryHold,
  })))
  const [camera, setCamera] = useState<CameraMode>('overview')
  const [scanner, setScanner] = useState(false)
  const [catalog, setCatalog] = useState<BuildingSummary[]>([])
  const [catalogError, setCatalogError] = useState(false)
  const [recent, setRecent] = useState<Journey[]>([])
  const [historyError, setHistoryError] = useState('')
  const [writing, setWriting] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const previousProfile = useRef<AccountMobility | null>(null)
  const historyRequest = useRef<AbortController | null>(null)
  const scanButton = useRef<HTMLButtonElement>(null)
  const travelling = status === 'running' || status === 'paused'
  const active = status === 'running'

  useLayoutEffect(() => () => {
    previousProfile.current = null
    useSimulator.getState().disposePersonal()
  }, [])
  useLayoutEffect(() => {
    const { preset, hard, preferences, endurance } = profile
    const mobility = { preset, hard, preferences, endurance }
    const state = useSimulator.getState()
    if (!previousProfile.current) state.beginPersonal(mobility)
    else if (JSON.stringify(previousProfile.current) !== JSON.stringify(profile)) state.revisePersonal(mobility)
    previousProfile.current = profile
  }, [profile])

  async function history(method: 'GET' | 'DELETE' | 'POST', trip?: { start: string; end: string }) {
    historyRequest.current?.abort()
    const controller = new AbortController()
    historyRequest.current = controller
    setWriting(true)
    setHistoryError('')
    try {
      const rows = await accountRequest<Journey[] | undefined>('journeys', {
        method, signal: controller.signal,
        headers: { ...buildingHeaders(), 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf_token },
        body: trip ? JSON.stringify(trip) : undefined,
      })
      if (!controller.signal.aborted) setRecent(rows ?? [])
    } catch (issue) {
      if (controller.signal.aborted) return
      if (issue instanceof AccountError && [401, 403].includes(issue.status)) refreshSession()
      setHistoryError('Journey history could not be updated.')
    } finally {
      if (!controller.signal.aborted) setWriting(false)
    }
  }

  useEffect(() => {
    void getBuildings().then(setCatalog).catch(() => setCatalogError(true))
    void history('GET')
    const poll = () => { if (!document.hidden) void useSimulator.getState().refreshCommunity() }
    poll()
    const timer = window.setInterval(poll, 30000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      historyRequest.current?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [])

  function navigate() {
    if (status === 'ready') {
      setCamera('first')
      document.querySelector<HTMLElement>('.visitor .stage')?.focus()
      void history('POST', { start, end })
    }
    play()
  }

  return <main className="workspace visitor">
    <div className="intro">
      <div><span className="mode-label">User Mode</span><h1>Welcome, {session.email.split('@')[0]}</h1></div>
      <button className="profile-settings" onClick={settings}><Settings2 size={17} />{profileLabel(profile)} · Profile settings</button>
    </div>
    <div className="visitor-layout">
      <section aria-label="Plan a journey" className="panel trip-planner">
        <label>Building<select aria-label="Building" disabled={travelling} value={buildingId()} onChange={event => switchBuilding(event.target.value)}>
          {(catalog.length ? catalog : [{ id: buildingId(), name: mall.name }]).map(site => <option value={site.id} key={site.id}>{site.name}</option>)}
        </select></label>
        {catalogError && <p role="alert">Other buildings could not be loaded. Reload to try again.</p>}
        <PlaceSearch origin value={start} disabled={travelling} change={id => select({ start: id })} />
        <PlaceSearch value={end} disabled={travelling} change={id => select({ end: id })} />
        {start === end ? <p role="status">Choose a different destination.</p> : <RouteSummary />}
        {status === 'arrived' ? <p role="status">Destination reached.</p> :
          <button className="primary-button" disabled={!active && (loading || !!error || !canStart || start === end)}
            onClick={navigate}>{active ? <Pause size={17} /> : <Play size={17} />}
            {active ? 'Pause navigation' : status === 'paused' ? 'Resume navigation' : 'Start navigation'}</button>}
        {status !== 'ready' && <button className="resilience-button" onClick={() => {
          setCamera('overview')
          select({ start, end })
        }}>New journey</button>}
        <p className="trip-note">Simulated movement in a building model. Confirm landmarks as you go.</p>
      </section>
      <div className="viewport-column">
        <Suspense fallback={<p role="status">Opening map…</p>}>
          <Viewport personal navigation cameraMode={camera} setCameraMode={setCamera} demoRevision={0} heatmap={false} setHeatmap={() => {}} />
        </Suspense>
        <div className="trip-tools">
          <button className="resilience-button" ref={scanButton} onClick={() => { pause(); setScanner(true) }}><Camera size={18} /> Scan an obstacle</button>
          <button className="resilience-button" onClick={() => {
            pause()
            const form = document.querySelector<HTMLDetailsElement>('#community-reports details')
            if (form) { form.open = true; form.querySelector('select')?.focus() }
          }}>Report an obstacle</button>
        </div>
        {scanner && <Suspense fallback={<p role="status">Opening scanner…</p>}>
          <Scanner personal demo={false} close={() => { setScanner(false); scanButton.current?.focus() }} />
        </Suspense>}
        <CommunityReports personal />
      </div>
      <section className="recent-trips" aria-label="Recent journeys">
        <h2>Recent journeys</h2>
        {historyError && <p role="alert">{historyError} <button onClick={() => void history('GET')}>Retry</button></p>}
        {!recent.length && !writing && !historyError && <p>Your last eight journeys will appear here.</p>}
        {recent.map(row => <div key={[row.building_id, row.start, row.end].join(':')}>
          <span><MapPin size={15} /> {row.building_name}</span>
          {row.building_id === buildingId() && nodes[row.start] && nodes[row.end]?.destination ?
            <button disabled={travelling} onClick={() => select({ start: row.start, end: row.end })}>
              {row.origin} <ArrowRight size={14} /> {row.destination}
            </button> : <p>{row.origin} → {row.destination}</p>}
        </div>)}
        {!!recent.length && (confirmClear ? <div>
          <p>Delete all recent journeys for this account?</p>
          <button disabled={writing} onClick={() => { setConfirmClear(false); void history('DELETE') }}>Delete journeys</button>
          <button onClick={() => setConfirmClear(false)}>Cancel</button>
        </div> : <button disabled={writing} onClick={() => setConfirmClear(true)}>Clear history</button>)}
      </section>
    </div>
  </main>
}

export function UserMode({ session, settings, revision, refreshSession }: Props) {
  const [profile, setProfile] = useState<AccountMobility | null>()
  const [loadedRevision, setLoadedRevision] = useState(-1)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    void accountRequest<AccountMobility | null>('profile', {
      signal: controller.signal, headers: { 'X-CSRF-Token': session.csrf_token },
    }).then(value => {
      if (!controller.signal.aborted) {
        setProfile(value)
        setLoadedRevision(revision)
      }
    }).catch(issue => {
      if (controller.signal.aborted) return
      if (issue instanceof AccountError && [401, 403].includes(issue.status)) refreshSession()
      setFailed(true)
    })
    return () => controller.abort()
  }, [session, revision, retry, refreshSession])
  // Keep the paused motion state (including distance walked) across retryable read errors.
  const waiting = revision !== loadedRevision
  const feedback = failed ? <main className="workspace"><p role="alert">Could not check your profile.</p>
    <button className="checkpoint-primary" onClick={() => setRetry(value => value + 1)}>Retry</button></main>
    : waiting ? <main className="workspace" role="status">Loading your mobility profile…</main> : null
  if (!profile && feedback) return feedback
  if (!profile) return <main className="workspace welcome"><h1>Plan your first trip</h1>
    <p>Set your mobility requirements once to check routes for you.</p>
    <button className="checkpoint-primary" onClick={settings}>Set up mobility profile</button></main>
  return <>{feedback}<div hidden={waiting || failed}>
    <PersonalJourney session={session} profile={profile} settings={settings} refreshSession={refreshSession} />
  </div></>
}
