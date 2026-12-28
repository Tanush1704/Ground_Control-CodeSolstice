import {
  Accessibility, ArrowDownRight, ArrowRight, ChevronDown, CircleAlert, Flag, Footprints, MapPin, Pause,
  PersonStanding, Play, RotateCcw, Route as RouteIcon, Timer,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { nodes, profiles } from '../simulation/mall'
import { useSimulator } from '../simulation/store'

const stops = Object.values(nodes).filter(node => node.kind && node.kind !== 'lift')
const icons = { wheelchair: Accessibility, pedestrian: Footprints, elderly: PersonStanding }
const metres = (value: number) => Number.isInteger(value) ? value + ' m' : value.toFixed(1) + ' m'

export function Planner() {
  const { start, end, profile, routes, status, speed, loading, error, notice, approachDistance, select, play, reset, retry, setSpeed, playable } = useSimulator(useShallow(state => ({
    start: state.start, end: state.end, profile: state.profile, routes: state.routes, status: state.status,
    speed: state.speed, loading: state.loading, error: state.error, notice: state.notice, approachDistance: state.approachDistance,
    select: state.select, play: state.play, reset: state.reset, retry: state.retry, setSpeed: state.setSpeed,
    playable: state.status !== 'blocked' && Boolean(state.motion.legs[state.motion.index]),
  })))
  const buttonText = status === 'running' ? 'Pause' : status === 'paused' ? 'Resume' : status === 'arrived' ? 'Arrived' : 'Start simulation'
  const distanceGap = routes?.conventional && routes.accessible
    ? Math.round((routes.accessible.distance - routes.conventional.distance) * 10) / 10
    : null
  return (
    <aside className="panel planner" aria-label="Route planner">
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
                {stops.map(node => <option key={node.id} value={node.id}>{node.label} · {node.floor ? 'L1' : 'G'}</option>)}
              </select>
            </span>
            <ChevronDown className="select-chevron" size={15} />
          </label>
          <label className="stop-field">
            <span className="stop-icon end-icon"><Flag size={15} /></span>
            <span className="stop-copy"><span>Destination</span>
              <select value={end} aria-label="Destination" onChange={event => select({ end: event.target.value })}>
                {stops.map(node => <option key={node.id} value={node.id}>{node.label} · {node.floor ? 'L1' : 'G'}</option>)}
              </select>
            </span>
            <ChevronDown className="select-chevron" size={15} />
          </label>
        </div>
        <h3 className="field-label">Visitor profile</h3>
        <div className="profiles" aria-label="Visitor profile">
          {profiles.map(item => {
            const Icon = icons[item.id]
            return <button className="profile" key={item.id} aria-pressed={profile === item.id} title={item.label} onClick={() => select({ profile: item.id })}>
              <Icon size={18} strokeWidth={1.85} /><span>{item.id === 'wheelchair' ? 'Wheelchair' : item.label}</span>
            </button>
          })}
        </div>
      </section>
      <section className="planner-compare" aria-busy={loading}>
        <div className="comparison-heading">
          <h3>Route comparison</h3>
          {distanceGap !== null && distanceGap > 0 && <span className="distance-gap">+{metres(distanceGap)} accessible</span>}
        </div>
        <div className="route-choice conventional">
          <span className="route-swatch" />
          <div><b>Conventional</b><span>Shortest path</span></div>
          <strong>{loading ? '…' : routes?.conventional ? metres(routes.conventional.distance + approachDistance) : '—'}</strong>
        </div>
        <div className={'route-choice accessible' + (routes && !routes.accessible ? ' unavailable' : '')}>
          <span className="route-swatch" />
          <div><b>Accessible</b><span>{routes && !routes.accessible ? '' : 'Profile-aware path'}</span></div>
          <strong>{loading ? '…' : routes?.accessible ? metres(routes.accessible.distance + approachDistance) : routes ? 'No accessible route available' : '—'}</strong>
        </div>
        <div className={'route-note' + (error || (routes && !routes.accessible) ? ' danger' : '')} aria-live="polite">
          {error || (routes && !routes.accessible) ? <CircleAlert size={15} /> : <ArrowDownRight size={15} />}
          <span>{error || (loading ? 'Calculating routes…' : notice || routes?.explanation || 'Choose an origin and destination.')}</span>
          {error && <button onClick={retry}>Retry <ArrowRight size={12} /></button>}
        </div>
      </section>
      <section className="planner-playback">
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
    </aside>
  )
}
