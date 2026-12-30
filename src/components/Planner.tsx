import {
  Armchair, Camera, ScanLine, ArrowDownRight, ArrowRight, ChevronDown, CircleAlert, Compass, Flag, GitCompareArrows, MapPin, Pause,
  Play, RotateCcw, Route as RouteIcon, ShieldCheck, Timer, MessageSquare,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { EvidenceBadge } from './EvidencePanel'
import { MobilitySettings } from './MobilitySettings'
import { floorName } from '../simulation/guidance'
import { duration, featureById, isMall, nodes } from '../simulation/mall'
import { currentRest } from '../simulation/motion'
import { strategies, type Strategy } from '../simulation/resilience'
import { useSimulator } from '../simulation/store'

const stops = Object.values(nodes).filter(node => isMall ? node.kind && node.kind !== 'lift' : node.kind === 'entrance' || node.destination)
const metres = (value: number) => Number.isInteger(value) ? value + ' m' : value.toFixed(1) + ' m'

export function Planner({ compare, toggleCompare, loadEndurance, loadResilience, loadEvidence, loadCheckpoints, loadScanner }: { compare: boolean; toggleCompare: () => void; loadEndurance: () => void; loadResilience: () => void; loadEvidence: () => void; loadCheckpoints: () => void; loadScanner: (demo: boolean) => void }) {
  const { start, end, routes, status, speed, loading, error, notice, approachDistance, approachSeconds, resting, recoveryRest, strategy, setStrategy, select, play, reset, retry, setSpeed, playable } = useSimulator(useShallow(state => ({
    start: state.start, end: state.end, routes: state.routes, status: state.status,
    speed: state.speed, loading: state.loading, error: state.error, notice: state.notice, approachDistance: state.approachDistance, approachSeconds: state.approachSeconds,
    resting: currentRest(state.motion)?.feature, recoveryRest: state.recoveryRest, strategy: state.strategy, setStrategy: state.setStrategy,
    select: state.select, play: state.play, reset: state.reset, retry: state.retry, setSpeed: state.setSpeed,
    playable: state.status !== 'blocked' && !state.recoveryBusy && Boolean(state.motion.legs[state.motion.index] || currentRest(state.motion)),
  })))
  const evidenceSnapshot = useSimulator(state => state.activeEvidenceSnapshot)
  const useSavedReports = useSimulator(state => state.useSavedReports)
  const findings = routes?.exclusions?.filter(item =>
    !item.evidence_state || item.feature_id && evidenceSnapshot?.features[item.feature_id]?.state === item.evidence_state)
  const buttonText = status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : status === 'arrived' ? 'Arrived' : 'Start simulation'
  const routeBlocked = routes && !routes.accessible
  const distanceGap = routes?.conventional && routes.accessible
    ? Math.round((routes.accessible.distance - routes.conventional.distance) * 10) / 10
    : null
  return (
    <aside id="route-planner" tabIndex={-1} className="panel planner" aria-label="Route planner">
      <section className="planner-setup">
        <div className="panel-heading">
          <span className="section-icon"><RouteIcon size={18} /></span>
          <h2>Route planner</h2>
        </div>
        <div className="stop-stack">
          <label className="stop-field">
            <span className="stop-icon start-icon"><MapPin size={16} /></span>
            <span className="stop-copy"><span>Start point</span>
              <select value={start} aria-label="Starting point" onChange={event => select({ start: event.target.value })}>
                {stops.map(node => <option key={node.id} value={node.id}>{node.label} · {floorName(node.floor)}</option>)}
              </select>
            </span>
            <ChevronDown className="select-chevron" size={15} />
          </label>
          <label className="stop-field">
            <span className="stop-icon end-icon"><Flag size={15} /></span>
            <span className="stop-copy"><span>Destination</span>
              <select value={end} aria-label="Destination" onChange={event => select({ end: event.target.value })}>
                {stops.map(node => <option key={node.id} value={node.id}>{node.label} · {floorName(node.floor)}</option>)}
              </select>
            </span>
            <ChevronDown className="select-chevron" size={15} />
          </label>
        </div>
        <MobilitySettings />
        <label className="mobility-field strategy-control"><span><ShieldCheck size={14} /> Routing strategy</span>
          <select aria-label="Routing strategy" value={strategy} onChange={event => setStrategy(event.target.value as Strategy)}>
            {Object.entries(strategies).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <button className="compare-toggle" aria-expanded={compare} aria-controls="profile-comparison-slot" onClick={toggleCompare}>
          <GitCompareArrows size={15} /> Compare profiles <ChevronDown size={14} />
        </button>

      </section>
      <section className="planner-compare" aria-busy={loading}>
        <div className="comparison-heading">
          <h3>Route comparison</h3>
          {distanceGap !== null && distanceGap > 0 && <span className="distance-gap">+{metres(distanceGap)} detour</span>}
        </div>
        <div className="route-choice conventional">
          <span className="route-swatch" />
          <div><b>Conventional</b><span>Shortest path without profile constraints</span></div>
          <strong>{loading ? '…' : routes?.conventional ? metres(routes.conventional.distance + approachDistance) : '—'}</strong>
        </div>
        <div className={'route-choice accessible' + (routeBlocked ? ' unavailable' : '')}>
          <span className="route-swatch" />
          <div><b>{recoveryRest ? 'Rest detour' : 'Accessible'}</b><span>{routeBlocked ? '' : recoveryRest ? 'Profile-checked path to seat' : 'Profile-checked path'}</span></div>
          <strong>{loading ? '…' : routes?.accessible ? metres(routes.accessible.distance + approachDistance) : routes ? 'No accessible route available' : '—'}</strong>
        </div>
        {!useSavedReports && routes?.accessible?.evidence?.status === 'verified' && <div className="planner-evidence"><EvidenceBadge state="verified" /> Monitored infrastructure</div>}
        {routes?.uncertain_alternative && <div className="route-choice uncertain-choice">
          <span className="route-swatch" /><div><b>Uncertain alternative</b><span>Preview only</span></div>
          <strong>{metres(routes.uncertain_alternative.distance)}</strong>
        </div>}
        {routes?.accessible?.duration_seconds !== undefined && <div className="journey-estimate">
          <span><Timer size={14} /><b>{duration(routes.accessible.duration_seconds + approachSeconds)}</b> estimated</span>
          {!!routes.accessible.rests?.length && <span><Armchair size={14} />{routes.accessible.rests.length} {routes.accessible.rests.length === 1 ? 'rest' : 'rests'}</span>}
        </div>}
        {!!routes?.accessible?.rests?.length && <ol className="journey-rests" aria-label="Scheduled rests">
          {routes.accessible.rests.map(stop => <li key={stop.index}><Armchair size={14} /><span>{featureById[stop.feature].label}</span><b>{duration(stop.seconds)}</b></li>)}
        </ol>}
        <div className={'route-note' + (error || (routeBlocked) ? ' danger' : '')} aria-live="polite">
          {error || (routeBlocked) ? <CircleAlert size={15} /> : <ArrowDownRight size={15} />}
          <span>{(error && [notice, error].filter(Boolean).join(' ')) || (loading ? 'Calculating routes…' : notice || routes?.explanation || 'Choose an origin and destination.')}</span>
          {error && <button onClick={retry}>Retry <ArrowRight size={12} /></button>}
        </div>
        {!!findings?.length && <details className="mobility-disclosure route-findings">
          <summary><CircleAlert size={14} /> Excluded infrastructure <ChevronDown size={14} /></summary>
          <ul className="decisions-list">{findings.map(item =>
            <li key={item.name + item.code + item.detail}><b>{item.name}</b> {item.evidence_state && <EvidenceBadge state={item.evidence_state} />} {item.detail}</li>)}</ul>
        </details>}
      </section>
      <section className="planner-playback">
        {resting && (status === 'running' || status === 'paused') && <p className="rest-progress"><Armchair size={15} />
          {status === 'paused' ? 'Rest paused at ' : 'Resting at '}{featureById[resting].label}
        </p>}
        <div className="playback-actions">
          <button className="primary-button" onClick={play} disabled={loading || Boolean(error) || !playable}>
            {status === 'running' ? <Pause size={15} fill="currentColor" /> : status === 'arrived' ? <Flag size={15} /> : <Play size={14} fill="currentColor" />}{buttonText}
          </button>
          <button className="icon-button reset-button" title="Reset simulation" aria-label="Reset simulation" onClick={reset}><RotateCcw size={17} /></button>
        </div>
        <div className="playback-speed">
          <span><Timer size={15} /> Speed</span>
          <div className="speed-options" aria-label="Simulation speed">
            {[.5, 1, 2, 4].map(value => <button key={value} aria-pressed={speed === value} onClick={() => setSpeed(value)}>{value}×</button>)}
          </div>
        </div>
      </section>
      <section className="planner-tools" aria-label="Simulator tools">
        <button className="endurance-demo" onClick={() => loadScanner(false)}><Camera size={15} /> Accessibility scanner <ArrowRight size={14} /></button>
        <details id="demo-library" tabIndex={-1} className="demo-library mobility-disclosure">
          <summary><Compass size={16} aria-hidden="true" /> Guided demos <ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="demo-options">
        {isMall && <button className="endurance-demo" onClick={loadEndurance}><Armchair size={15} /> Try walking endurance <ArrowRight size={14} /></button>}
        {isMall && <button className="endurance-demo" onClick={loadResilience}><ShieldCheck size={15} /> What if something goes wrong? <ArrowRight size={14} /></button>}
        {isMall && <button className="endurance-demo" onClick={loadEvidence}><ShieldCheck size={15} /> Can you trust this route? <ArrowRight size={14} /></button>}
        {isMall && <button className="endurance-demo" onClick={loadCheckpoints}><MapPin size={15} /> What if I get lost? <ArrowRight size={14} /></button>}
        {isMall && <button className="endurance-demo" onClick={() => loadScanner(true)}><ScanLine size={15} /> See it. Report it. Reroute. <ArrowRight size={14} /></button>}
        {isMall && <button className="endurance-demo" onClick={() => {
          const guide = document.querySelector<HTMLDetailsElement>('#report-walkthrough')
          if (guide) {
            guide.open = true
            guide.querySelector('summary')?.focus()
            guide.scrollIntoView({ block: 'center' })
          }
        }}><MessageSquare size={15} /> A report changes the next trip <ArrowRight size={14} /></button>}
          </div>
        </details>
      </section>
    </aside>
  )
}
