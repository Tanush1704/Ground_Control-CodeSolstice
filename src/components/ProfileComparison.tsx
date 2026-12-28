import { useEffect, useMemo, useState } from 'react'
import { Armchair, ArrowRight, ChartNoAxesCombined, ChevronDown, CircleAlert, MapPin, Play, Route, Waypoints } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { getComparison, type Comparison } from '../simulation/api'
import { destinations, duration, featureById, nodes, type Profile } from '../simulation/mall'
import { configured, profileById, profiles } from '../simulation/mobility'
import { EvidenceBadge } from './EvidencePanel'
import { evidenceParameters, useSimulator } from '../simulation/store'

const statusNames = { reachable: 'Reachable', limited: 'Limited', unreachable: 'Unreachable', unknown: 'Unverified' }

function Result({ result, profile, showRoute, showHeatmap }: {
  result: Comparison; profile: Profile; showRoute: (play?: boolean) => void; showHeatmap: () => void
}) {
  const { routes, analysis, heatmap } = result
  const { current, baseline, comparison } = analysis
  const itinerary = routes.accessible
  const findings = routes.exclusions ?? []
  const reachable = routes.accessible !== null
  const liftNames = new Set(routes.accessible?.legs.map(leg => leg.elevator).filter(Boolean))
  return <article className="profile-result">
    <h3>{profileById[profile].label}</h3>
    <p className={reachable ? 'comparison-route' : 'comparison-route danger'}>
      {reachable ? <Route size={16} /> : <CircleAlert size={16} />}
      <strong>{routes.accessible ? routes.accessible.distance.toFixed(1) + ' m' : 'No verified route'}</strong>
      {[...liftNames].map(id => <span key={id}>{id === 'west_lift' ? 'West elevator' : 'East elevator'}</span>)}
    </p>
    <p className="mobility-hint">{routes.explanation}</p>
    {itinerary?.evidence?.status === 'verified' && <p className="mobility-hint"><EvidenceBadge state="verified" /> Monitored fixtures</p>}
    {routes.uncertain_alternative && <p className="mobility-hint">Uncertain alternative · {routes.uncertain_alternative.distance.toFixed(1)} m</p>}
    <dl className="profile-metrics">
      <div><dt>Estimated journey</dt><dd>{itinerary?.duration_seconds === undefined ? '—' : duration(itinerary.duration_seconds)}</dd></div>
      <div><dt>Scheduled rests</dt><dd>{itinerary ? itinerary.rests?.length || 'None' : '—'}</dd></div>
      <div><dt>Reachable destinations</dt><dd>{current.reachable} / {current.total}</dd></div>
      <div><dt>Infrastructure impact</dt><dd>{baseline.reachable} → {current.reachable} ({comparison.reachability_change_pp > 0 ? '+' : ''}{comparison.reachability_change_pp} pp)</dd></div>
    </dl>
    {!!itinerary?.rests?.length && <p className="mobility-hint rest-comparison"><Armchair size={13} />
      {itinerary.rests.map(stop => featureById[stop.feature].label).join(' → ')}
    </p>}
    {comparison.newly_accessible.length > 0 && <p className="mobility-hint">Newly reachable · {comparison.newly_accessible.map(id => nodes[id].label).join(', ')}</p>}
    <div className="profile-destination-states" aria-label="Heatmap by destination">
      {destinations.map(({ id, label }) => {
        const status = heatmap.nodes[id]
        return <span data-heat={status} key={id}><i aria-hidden="true" />{label}<small>{statusNames[status]}</small></span>
      })}
    </div>
    {findings.length > 0 && <details className="mobility-disclosure">
      <summary><CircleAlert size={14} /> Excluded infrastructure <ChevronDown size={14} /></summary>
      <ul className="decisions-list">{findings.map(item => <li key={item.name + item.code + item.detail}><b>{item.name}</b> {item.detail}</li>)}</ul>
    </details>}
    <div className="comparison-actions">
      <button onClick={() => showRoute()}><Route size={14} />Show route</button>
      <button onClick={showHeatmap}><Waypoints size={14} />Show heatmap</button>
      {reachable && <button onClick={() => showRoute(true)}><Play size={14} />Play route</button>}
    </div>
  </article>
}

export function ProfileComparison({ explore }: { explore: (profile: Profile, layer: 'route' | 'heatmap' | 'play') => void }) {
  const { start, end, profile, mobility, changes, edits, enduranceDemoProfile, strategy, evidenceVersion } = useSimulator(useShallow(state => ({
    start: state.start, end: state.end, profile: state.profile, mobility: state.mobility, changes: state.changes, edits: state.edits,
    enduranceDemoProfile: state.enduranceDemoProfile, strategy: state.strategy, evidenceVersion: state.evidenceVersion,
  })))
  const [comparisonProfile, setComparisonProfile] = useState<Profile>(mobility.endurance.max_distance !== null && profile !== 'pedestrian' ? 'pedestrian' : profile === 'powered' ? 'wheelchair' : 'powered')
  const other = profile === comparisonProfile ? (profile === 'powered' ? 'wheelchair' : 'powered') : comparisonProfile
  const alternative = useMemo(() => enduranceDemoProfile?.preset === other
    ? enduranceDemoProfile
    : configured(other, edits), [other, edits, enduranceDemoProfile])
  const [retries, setRetries] = useState(0)
  const [answer, setAnswer] = useState<{ key: string; scenarios: [Comparison, Comparison] | null }>()
  const key = JSON.stringify([start, end, mobility, alternative, changes, strategy, evidenceVersion, retries])
  const result = answer?.key === key ? answer.scenarios : undefined

  useEffect(() => {
    const controller = new AbortController()
    getComparison({ start, end, profile: mobility, changes, alternative, strategy, ...evidenceParameters(useSimulator.getState()) }, controller.signal)
      .then(scenarios => { if (!controller.signal.aborted) setAnswer({ key, scenarios }) })
      .catch(() => { if (!controller.signal.aborted) setAnswer({ key, scenarios: null }) })
    return () => controller.abort()
  }, [start, end, mobility, changes, alternative, strategy, key])

  function revisit(id: Profile, layer: 'route' | 'heatmap' | 'play') {
    if (id !== profile) setComparisonProfile(profile)
    explore(id, layer)
  }

  return <section className="panel profile-comparison" aria-label="Profile comparison" aria-busy={result === undefined}>
    <div className="profile-comparison-header">
      <div>
        <div className="panel-heading"><span className="section-icon"><ChartNoAxesCombined size={17} /></span><h2>Compare profiles</h2></div>
        <p className="shared-trip"><MapPin size={13} />{nodes[start].label}<ArrowRight size={13} />{nodes[end].label}</p>
      </div>
      <label className="mobility-field"><span>Compare with</span>
        <select value={other} onChange={event => setComparisonProfile(event.target.value as Profile)}>
          {profiles.filter(item => item.id !== profile).map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select>
      </label>
    </div>
    {result === undefined && <p className="analysis-loading" role="status">Comparing this journey…</p>}
    {result === null && <div className="route-note danger" role="status"><CircleAlert size={15} /><span>Comparison unavailable.</span><button onClick={() => setRetries(value => value + 1)}>Retry</button></div>}
    {result && <div className="comparison-columns">
      {[profile, other].map((id, index) => <Result key={id} result={result[index]} profile={id}
        showRoute={play => revisit(id, play ? 'play' : 'route')} showHeatmap={() => revisit(id, 'heatmap')} />)}
    </div>}
  </section>
}
