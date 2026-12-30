import { useLiveEvidence } from '../simulation/useLiveEvidence'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Armchair, ArrowRight, Building2, Camera, CircleAlert, Compass, Flag, MapPin, Pause, Play, Settings2, ShieldCheck } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { buildingHeaders, buildingId, getBuildings, switchBuilding, type BuildingSummary } from '../simulation/building'
import { hasCommunitySource } from '../simulation/community'
import { floorName } from '../simulation/guidance'
import { landmarkLabel, landmarks } from '../simulation/checkpoints'
import { destinations, duration, featureById, mall, nodes, type CameraMode } from '../simulation/mall'
import { legWalking } from '../simulation/motion'
import { useSimulator } from '../simulation/store'
import { AccountError, accountRequest, type Session } from './account-api'
import type { AccountProfiles, SavedProfile } from './useAccountProfiles'
import { ProfileChooser } from './ProfileChooser'
import { CommunityReports } from './CommunityReports'
import './user-mode.css'

const Scanner = lazy(() => import('./AccessibilityScanner'))
const Viewport = lazy(() => import('./Viewport'))

type Journey = {
  building_id: string; building_name: string; start: string; end: string; origin: string; destination: string
}
type Props = {
  session: Session; profiles: AccountProfiles; settings: () => void; create: () => void
  accountOpen: boolean; refreshSession: () => void
}
const starts = Object.values(nodes).filter(node => node.destination || node.kind === 'entrance' || landmarks[node.id])
const place = (id: string) => nodes[id].label ? nodes[id].label + ' · ' + floorName(nodes[id].floor) : landmarkLabel(id)

function PlaceSearch({ origin, value, change, disabled }: {
  origin?: boolean; value: string; change: (id: string) => void; disabled: boolean
}) {
  const choices = origin ? starts : destinations
  const label = origin ? 'Starting point' : 'Destination'
  const list = origin ? 'origins' : 'destinations'
  const [filter, setFilter] = useState<string | null>(null)
  const [cursor, setCursor] = useState(-1)
  const results = choices.filter(node => place(node.id).toLowerCase().includes((filter ?? '').trim().toLowerCase()))
  const Icon = origin ? MapPin : Flag
  function open() {
    setFilter('')
    setCursor(-1)
  }
  function choose(id: string) {
    change(id)
    setFilter(null)
  }
  return <div className="place-search">
    <span className={'place-icon ' + (origin ? 'start-icon' : 'end-icon')}><Icon size={17} aria-hidden="true" /></span>
    <div className="place-field">
      <label htmlFor={list + '-search'}>{label}</label>
      <input id={list + '-search'} type="search" role="combobox" aria-autocomplete="list" autoComplete="off"
        aria-expanded={filter !== null} aria-controls={list} disabled={disabled} placeholder="Search a place or floor"
        aria-activedescendant={filter !== null && results[cursor] ? list + '-' + results[cursor].id : undefined}
        value={filter ?? place(value)}
        onFocus={open} onClick={() => { if (filter === null) open() }}
        onChange={event => { setFilter(event.target.value); setCursor(-1) }}
        onBlur={() => setFilter(null)}
        onKeyDown={event => {
          if (event.key === 'Escape') { setFilter(null); return }
          if (event.key === 'Enter' && filter !== null && results[Math.max(0, cursor)]) {
            event.preventDefault()
            choose(results[Math.max(0, cursor)].id)
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (filter === null) setFilter('')
            const count = filter === null ? choices.length : results.length
            const index = cursor < 0 || filter === null ? (event.key === 'ArrowUp' ? count - 1 : 0)
              : Math.max(0, Math.min(count - 1, cursor + (event.key === 'ArrowDown' ? 1 : -1)))
            setCursor(index)
            requestAnimationFrame(() => document.getElementById(list + '-' + (filter === null ? choices : results)[index]?.id)
              ?.scrollIntoView({ block: 'nearest' }))
          }
        }} />
    </div>
    <ul id={list} role="listbox" aria-label={label + ' choices'} hidden={filter === null}>
      {results.map((node, index) => <li key={node.id} id={list + '-' + node.id} role="option" aria-selected={cursor === index}
        onPointerDown={event => event.preventDefault()} onClick={() => choose(node.id)}>
        <strong>{node.label ?? landmarkLabel(node.id)}</strong><small>{floorName(node.floor)}</small>
      </li>)}
      {!results.length && <li role="presentation"><span role="status">No matching places. Try a floor name.</span></li>}
    </ul>
  </div>
}

function WalkingCapacity() {
  const { limit, remaining } = useSimulator(useShallow(state => {
    const limit = state.mobility.endurance.max_distance
    return { limit, remaining: limit === null ? 0 : Math.max(0, Math.floor((limit - (state.motion.walked ?? 0)) * 10 + 1e-8)) / 10 }
  }))
  if (limit === null) return null
  return <div className="walking-capacity">
    <span><Armchair size={15} aria-hidden="true" /> Walking before a rest</span>
    <meter min={0} max={limit} value={remaining} aria-label="Remaining continuous walking capacity" />
    <span><strong>{remaining.toFixed(1)} m</strong> remaining of {limit} m</span>
  </div>
}

function RouteSummary() {
  const { routes, notice, error, retry, loading, approachDistance, approachSeconds, communityError, index, offset, restIndex, restDetour, hard, community, recoveryHold } =
    useSimulator(useShallow(state => ({
      routes: state.routes, notice: state.notice, error: state.error, retry: state.retry, loading: state.loading,
      approachDistance: state.approachDistance, approachSeconds: state.approachSeconds, communityError: state.communityError,
      index: state.motion.index, offset: state.assessmentOffset, restIndex: state.motion.restIndex ?? 0, restDetour: Boolean(state.recoveryRest),
      hard: state.mobility.hard, recoveryHold: state.recoveryHold,
      community: Object.keys(state.routes?.accessible?.evidence?.features ?? {})
        .some(id => hasCommunitySource(state.activeEvidenceSnapshot, id)),
    })))
  const route = routes?.accessible
  const walking = (route?.legs.reduce((sum, leg) => sum + (leg.walking_distance ?? 0), 0) ?? 0)
    + (routes?.recovery_prefix ? legWalking(routes.recovery_prefix) : 0)
  const walkingFindings = routes?.exclusions?.filter(item => item.code === 'walking_endurance' ||
    ['rest_unreachable', 'rest_stretch', 'rest_unsuitable'].includes(item.code)) ?? []
  const otherFindings = routes?.exclusions?.filter(item => !walkingFindings.includes(item)) ?? []
  const backups = routes?.resilience?.failures.filter(item => item.last_use + offset >= index)
  const rests = route?.rests?.slice(restIndex) ?? []
  return <div className="trip-summary">
    {communityError && <p role="alert">Reports could not refresh. Conditions may have changed.</p>}
    {error ? <p role="alert">{notice && <>{notice} </>}{error} <button className="resilience-button" onClick={retry}>Retry</button></p>
      : recoveryHold ? <div className="trip-hold">
        <strong>Confirm your location to continue</strong>
        <p>Navigation is paused. Use the landmark controls by the map to check the remaining route.</p>
      </div>
      : loading ? <p className="trip-status" role="status">Checking your route…</p>
      : route ? <>
        <h3>{restDetour ? 'Route to a rest stop' : 'Recommended route'}</h3>
        <dl className="trip-metrics">
          <div><dt>Total travel</dt><dd>{(route.distance + approachDistance).toFixed(1)} <span>m</span></dd></div>
          <div><dt>Walking</dt><dd>{walking.toFixed(1)} <span>m</span></dd></div>
          <div><dt>Estimated time</dt><dd>{route.duration_seconds === undefined ? '—' : duration(route.duration_seconds + approachSeconds)}</dd></div>
        </dl>
        {walking < route.distance + approachDistance - .1 && <p className="route-evidence-note">Elevator travel is included in total travel, outside the walking allowance.</p>}
        <p className="route-confidence"><ShieldCheck size={16} aria-hidden="true" /> <span>Fits this profile in the model</span></p>
        <p className="route-evidence-note">{community ? 'Includes community observations.' : route.evidence?.status === 'verified'
          ? 'Uses current evidence for monitored features.' : 'Based on building model data.'}</p>
        <p className="trip-status" role="status">{notice || routes.explanation}</p>
        {!!rests.length && <ul className="trip-rests" aria-label="Planned rest stops">
          {rests.map(rest => <li key={rest.index}><Armchair size={15} aria-hidden="true" /> <span>{featureById[rest.feature].label} · {duration(rest.seconds)} rest</span></li>)}
        </ul>}
      </> : <div role="alert">
        <strong>No verified route found</strong>
        <p>{notice || routes?.explanation || 'Pause somewhere safe. Confirm your landmark or ask someone nearby for assistance.'}</p>
        {routes?.uncertain_alternative && <p>An alternative depends on uncertain conditions. Guidance is paused.</p>}
        {walkingFindings[0]?.name === 'Walking without a rest' && <p>{walkingFindings[0].detail}</p>}
      </div>}
    <WalkingCapacity />
    <details className="trip-details">
      <summary>Requirements, exclusions and backups</summary>
      <dl className="trip-requirements">
        <div><dt>Minimum passage</dt><dd>{Math.max(hard.width, hard.passage)} m</dd></div>
        <div><dt>Configured turning space</dt><dd>{hard.turning} m</dd></div>
        <div><dt>Maximum ramp slope</dt><dd>{hard.slope}%</dd></div>
        <div><dt>Maximum step height</dt><dd>{(hard.step * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })} cm</dd></div>
        <div><dt>Stairs</dt><dd>{hard.stairs ? 'Allowed' : 'Excluded'}</dd></div>
      </dl>
      {!!walkingFindings.length && <><h4>Walking and rest options</h4>
        <ul>{walkingFindings.map((item, i) => <li key={i}><b>{item.name}</b> {item.detail}</li>)}</ul></>}
      {!!otherFindings.length && <details><summary>Other infrastructure findings</summary>
        <ul>{otherFindings.map((item, i) => <li key={i}><b>{item.name}</b> {item.detail}</li>)}</ul>
      </details>}
      {!!backups?.length && <><h4>Backups along your route</h4>
        {backups.map(item => {
          const check = item.checks.find(check => check.index + offset >= index)
          const alternatives = check?.recovery_features.filter(id => id !== item.id && ['elevator', 'rest', 'ramp'].includes(featureById[id]?.type))
          return <p key={item.id}><b>{item.label}</b> · {item.single_point ? 'No backup at some points.' : 'Backup available.'}
            {check?.reason || alternatives?.length ? ' ' + (check?.reason || 'Alternative via ' + alternatives?.map(id => featureById[id].label).join(', ')) : ''}</p>
        })}
      </>}
    </details>
  </div>
}

function PersonalJourney({ profile, profiles, settings, session, refreshSession }:
  Omit<Props, 'create' | 'accountOpen'> & { profile: SavedProfile }) {
  const { start, end, status, loading, error, play, select, pause, canStart } = useSimulator(useShallow(state => ({
    start: state.start, end: state.end, status: state.status, loading: state.loading, error: state.error, play: state.play,
    select: state.select, pause: state.pause,
    canStart: Boolean(state.routes?.accessible) && !state.evidenceBusy && !state.recoveryBusy && !state.recoveryHold,
  })))
  const [camera, setCamera] = useState<CameraMode>('overview')
  const [scanner, setScanner] = useState(false)
  const [catalog, setCatalog] = useState<BuildingSummary[]>([])
  const [catalogError, setCatalogError] = useState(false)
  const buildings = catalog.some(site => site.id === buildingId()) ? catalog : [{ id: buildingId(), name: mall.name }, ...catalog]
  const [recent, setRecent] = useState<Journey[]>([])
  const [historyError, setHistoryError] = useState('')
  const [writing, setWriting] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [switchTo, setSwitchTo] = useState<SavedProfile | null>(null)
  const confirmSwitch = useRef<HTMLButtonElement>(null)
  const switcher = useRef<HTMLSelectElement>(null)
  const previousProfile = useRef<SavedProfile | null>(null)
  const historyRequest = useRef<AbortController | null>(null)
  const scanButton = useRef<HTMLButtonElement>(null)
  const travelling = status === 'running' || status === 'paused'
  const active = status === 'running'

  useLayoutEffect(() => () => {
    previousProfile.current = null
    useSimulator.getState().disposePersonal()
  }, [])
  useLayoutEffect(() => {
    const { preset, hard, preferences, endurance } = profile.mobility
    const mobility = { preset, hard, preferences, endurance }
    const state = useSimulator.getState()
    if (!previousProfile.current) state.beginPersonal(mobility)
    else if (previousProfile.current.id !== profile.id ||
             JSON.stringify(previousProfile.current.mobility) !== JSON.stringify(profile.mobility)) {
      state.revisePersonal(mobility)
    }
    previousProfile.current = profile
  }, [profile])

  useLayoutEffect(() => {
    if (switchTo) confirmSwitch.current?.focus()
  }, [switchTo])

  const profileBusy = profiles.busy || profiles.loading || Boolean(profiles.loadError)
  async function chooseProfile(id: number) {
    if (profileBusy || id === profile.id) return
    const target = profiles.collection?.profiles.find(item => item.id === id)
    if (!target) return
    const simulator = useSimulator.getState()
    const recovering = status === 'blocked' && (simulator.recoveryHold || simulator.motion.walked)
    if (status === 'running' || status === 'paused' || recovering) {
      pause()
      setSwitchTo(target)
      return
    }
    await profiles.change(`/${id}/active`, 'PUT')
    requestAnimationFrame(() => switcher.current?.focus())
  }

  async function switchProfile() {
    if (!switchTo) return
    const id = switchTo.id
    setSwitchTo(null)
    await profiles.change(`/${id}/active`, 'PUT')
    requestAnimationFrame(() => switcher.current?.focus())
  }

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

  useLiveEvidence()

  useEffect(() => {
    void getBuildings().then(setCatalog).catch(() => setCatalogError(true))
    void history('GET')
    return () => historyRequest.current?.abort()
  }, [])

  function navigate() {
    if (status === 'ready') {
      setCamera('first')
      document.getElementById('journey-location')?.focus()
      void history('POST', { start, end })
    }
    play()
  }

  return <main className="workspace visitor">
    <div className="intro">
      <div><span className="mode-label">User Mode · Simulated navigation</span><h1>Plan your journey</h1></div>
      <div className="active-profile-control">
        <label>Active mobility profile
          <select ref={switcher} value={profile.id} disabled={profileBusy || Boolean(switchTo)}
            onChange={event => void chooseProfile(Number(event.target.value))}>
            {profiles.collection?.profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <button className="profile-settings" disabled={profileBusy || Boolean(switchTo)} onClick={settings}><Settings2 size={17} /> Manage profiles</button>
      </div>
    </div>
    {switchTo && <section className="panel profile-switch-confirm" aria-label="Confirm profile switch">
      <p>Switch to <strong>{switchTo.name}</strong>? GroundControl will recheck the remaining route. Navigation stays paused until you resume.</p>
      <div className="account-actions">
        <button ref={confirmSwitch} className="account-secondary" disabled={profileBusy} onClick={() => void switchProfile()}>Switch profile</button>
        <button className="account-secondary" onClick={() => {
          setSwitchTo(null)
          requestAnimationFrame(() => switcher.current?.focus())
        }}>Cancel</button>
      </div>
    </section>}
    <div className="visitor-layout">
      <section id="journey-planner" tabIndex={-1} aria-label="Plan a journey" className="panel trip-planner">
        <div className="trip-plan-heading"><h2>Your trip</h2><a href="#journey-location"><Compass size={16} aria-hidden="true" /> View map</a></div>
        <label className="trip-building"><span><Building2 size={15} aria-hidden="true" /> Building</span><select aria-label="Building" disabled={travelling} value={buildingId()} onChange={event => switchBuilding(event.target.value)}>
          {buildings.map(site => <option value={site.id} key={site.id}>{site.name}</option>)}
        </select></label>
        {catalogError && <p role="alert">Other buildings could not be loaded. Reload to try again.</p>}
        <PlaceSearch origin value={start} disabled={travelling} change={id => select({ start: id })} />
        <PlaceSearch value={end} disabled={travelling} change={id => select({ end: id })} />
        {start === end ? <p role="status">Choose a different destination.</p> : <RouteSummary />}
        {status === 'arrived' ? <p role="status">Destination reached.</p> :
          <button className="primary-button" disabled={!active && (profileBusy || Boolean(switchTo) || loading || !!error || !canStart || start === end)}
            onClick={navigate}>{active ? <Pause size={17} /> : <Play size={17} />}
            {active ? 'Pause navigation' : status === 'paused' ? 'Resume navigation' : 'Start navigation'}</button>}
        {status !== 'ready' && <button className="resilience-button" onClick={() => {
          setCamera('overview')
          select({ start, end })
        }}>New journey</button>}
        <p className="trip-note"><CircleAlert size={15} aria-hidden="true" /> Confirm a visible landmark before correcting your position.</p>
      </section>
      <div className="viewport-column">
        <Suspense fallback={<p role="status">Opening map…</p>}>
          <Viewport personal navigation cameraMode={camera} setCameraMode={setCamera} demoRevision={0} heatmap={false} setHeatmap={() => {}} />
        </Suspense>
        <div className="trip-tools"><a className="resilience-button trip-plan-link" href="#journey-planner"><MapPin size={16} aria-hidden="true" /> Trip controls</a>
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
        {writing && <p role="status">Updating recent journeys…</p>}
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

export function UserMode({ session, profiles, settings, create, accountOpen, refreshSession }: Props) {
  const { collection, busy, loading, loadError, actionError, reload, change } = profiles
  const selected = collection?.profiles.find(profile => profile.id === collection.active_id)
  const activeId = selected?.id ?? null
  const hasCollection = Boolean(collection)
  const firstView = useRef(true)

  useLayoutEffect(() => {
    if (!hasCollection || accountOpen || busy) return
    if (activeId === null) {
      document.querySelector<HTMLElement>('.profile-choice h1')?.focus({ preventScroll: true })
      firstView.current = true
    } else if (firstView.current) {
      document.querySelector<HTMLSelectElement>('.active-profile-control select')?.focus()
      firstView.current = false
    }
  }, [activeId, hasCollection, accountOpen, busy])

  return <>
    {!accountOpen && (loadError || actionError) && <div className="workspace profile-action-error" role="alert">
      {loadError || actionError} {loadError && <button className="account-secondary" onClick={reload}>Retry</button>}
    </div>}
    {!collection ? !loadError && <main className="workspace" role="status">Loading your mobility profiles…</main>
      : selected ? <PersonalJourney session={session} profile={selected} profiles={profiles}
          settings={settings} refreshSession={refreshSession} />
      : <ProfileChooser profiles={collection.profiles} busy={busy || loading || Boolean(loadError)} create={create}
          select={id => { void change(`/${id}/active`, 'PUT') }} />}
  </>
}
