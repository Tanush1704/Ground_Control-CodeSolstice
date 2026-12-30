import { useState } from 'react'
import {
  Armchair, ArrowDownUp, ArrowRight, ArrowUpRight, BarChart3, ChevronDown, CircleAlert, Construction,
  DoorOpen, GitCompareArrows, Plus, Radar, RotateCcw, Route, SlidersHorizontal, TrendingUp, TriangleAlert, Unplug,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { getAnalysis, type FeatureImpact } from '../simulation/api'
import { defaultFeatures, features, nodes, profiles, type Feature } from '../simulation/mall'
import { hasCommunitySource } from '../simulation/community'
import { EvidenceBadge } from './EvidencePanel'
import { MobilitySettings } from './MobilitySettings'
import { useSimulator } from '../simulation/store'
import { useScenarioData } from '../simulation/useScenarioData'

const featureIcons = { elevator: ArrowDownUp, corridor: Route, ramp: TrendingUp, obstacle: Construction, proposed: Plus, rest: Armchair, proposed_rest: Armchair, door: DoorOpen }
const featureStatus: Record<string, [string, string]> = {
  elevator: ['Online', 'Offline'], corridor: ['Open', 'Blocked'], ramp: ['Open', 'Closed'],
  obstacle: ['Clear', 'Obstructed'], proposed: ['Installed', 'Proposed'],
  rest: ['Available', 'Unavailable'], proposed_rest: ['Installed', 'Proposed'], door: ['Open', 'Closed'],
}

const isProposal = (type: string) => type === 'proposed' || type === 'proposed_rest'
const isRestArea = (type: string) => type === 'rest' || type === 'proposed_rest'

function Control({ feature }: { feature: Feature }) {
  const { available, toggle, loading } = useSimulator(useShallow(state => ({
    available: state.changes[feature.id] ?? defaultFeatures[feature.id], toggle: state.toggle, loading: state.loading,
  })))
  const Icon = featureIcons[feature.type as keyof typeof featureIcons] ?? Unplug
  const state = featureStatus[feature.type][available ? 0 : 1]
  const action = feature.type === 'door' ? (available ? 'Close' : 'Open')
    : available ? feature.type === 'obstacle' ? 'Obstruct' : isProposal(feature.type) ? 'Remove' : 'Disable'
      : isProposal(feature.type) ? 'Add' : 'Restore'
  return (
    <button
      type="button"
      className={'feature-control ' + (!available && !isProposal(feature.type) ? 'offline' : '')}
      onClick={() => toggle(feature.id)} disabled={loading} aria-label={action + ' ' + feature.label}
      title={action + ' ' + feature.label}
    >
      <Icon size={15} /><span className="feature-name">{feature.label}</span><span className="feature-state">{state}</span>
    </button>
  )
}

export function InfrastructureControls() {
  const [expanded, setExpanded] = useState(false)
  const changes = useSimulator(state => state.changes)
  const endurance = useSimulator(state => state.mobility.endurance.max_distance !== null || state.mobility.preferences.prefer_seating)
  const active = features.filter(feature => (changes[feature.id] ?? feature.available) !== feature.available).length
  return (
    <section id="infrastructure-controls" tabIndex={-1} className="panel infrastructure-controls" aria-label="Infrastructure controls">
      <div className="infrastructure-row">
        <div className="infrastructure-title"><SlidersHorizontal size={17} /><h2>Simulated infrastructure</h2></div>
        <div className="quick-controls">{features.filter(feature => feature.type === 'elevator').map(feature => <Control key={feature.id} feature={feature} />)}</div>
        <button className="more-button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="additional-controls">
          {expanded ? 'Fewer controls' : 'All controls'}{active > 0 && <span className="changed-count">{active}</span>}<ChevronDown size={15} />
        </button>
      </div>
      {expanded && <div id="additional-controls">
        <div className="additional-controls">{features.filter(feature => feature.type !== 'elevator' && feature.type !== 'door' && !isRestArea(feature.type))
          .map(feature => <Control key={feature.id} feature={feature} />)}</div>
        <details className="mobility-disclosure door-controls">
          <summary><DoorOpen size={15} /> Doorways and entrances <ChevronDown size={14} /></summary>
          <div className="additional-controls">{features.filter(feature => feature.type === 'door')
            .map(feature => <Control key={feature.id} feature={feature} />)}</div>
        </details>
      </div>}
      {(endurance || expanded) && <div className="additional-controls rest-controls" aria-label="Resting areas" role="group">
        <span><Armchair size={15} /> Resting areas</span>
        {features.filter(feature => isRestArea(feature.type)).map(feature => <Control key={feature.id} feature={feature} />)}
      </div>}
    </section>
  )
}

export function useAnalysis(enabled: boolean) {
  return useScenarioData(enabled, getAnalysis)
}

type AnalysisProps = ReturnType<typeof useAnalysis>
const formatted = (value: number | null, unit: string) => value === null ? '—' : value + unit
const signed = (value: number | null, unit: string) => value !== null && value > 0 ? '+' + formatted(value, unit) : formatted(value, unit)

export function AnalysisSummary({ result, loading, error, retry }: AnalysisProps) {
  const { start, profile, limit, changed, routeLoading, setInfrastructure } = useSimulator(useShallow(state => ({
    start: state.start, profile: state.profile, limit: state.mobility.endurance.max_distance, routeLoading: state.loading, setInfrastructure: state.setInfrastructure,
    changed: features.some(feature => (state.changes[feature.id] ?? feature.available) !== feature.available),
  })))
  const metrics = result?.current
  const baseline = result?.baseline
  const comparison = result?.comparison
  const delta = comparison?.reachability_change_pp ?? 0
  const rows = metrics && baseline ? [
    { label: 'Reachable destinations', before: baseline.reachable + ' / ' + baseline.total, after: metrics.reachable + ' / ' + metrics.total },
    { label: 'Reachability', before: formatted(baseline.reachability, '%'), after: formatted(metrics.reachability, '%') },
    { label: 'Average accessible trip', before: formatted(baseline.average_distance, ' m'), after: formatted(metrics.average_distance, ' m') },
    { label: 'Extra vs. shortest', before: formatted(baseline.additional_distance, ' m'), after: formatted(metrics.additional_distance, ' m') },
    { label: 'Inaccessible destinations', before: baseline.inaccessible.length, after: metrics.inaccessible.length },
    { label: 'Critical bottlenecks', before: baseline.critical_count, after: metrics.critical_count },
  ] : []
  return (
    <aside className="panel analysis-summary" aria-label="Analysis results" aria-busy={loading}>
      <div className="panel-heading analysis-heading">
        <span className="section-icon"><BarChart3 size={18} /></span><h2>Accessibility impact</h2>
        <button className="reset-infrastructure" disabled={!changed || routeLoading} onClick={() => setInfrastructure({}, 'Original infrastructure restored.')} aria-label="Reset infrastructure" title="Reset infrastructure"><RotateCcw size={15} /></button>
      </div>
      <p className="analysis-origin">From {nodes[start].label?.toLowerCase()} · {profiles.find(item => item.id === profile)?.label.toLowerCase()}{limit !== null && ` · ${limit} m walking limit`}</p>
      <details className="mobility-disclosure analysis-profile">
        <summary><SlidersHorizontal size={14} /> Change mobility profile <ChevronDown size={14} /></summary>
        <MobilitySettings />
      </details>
      {error && <div className="route-note danger"><CircleAlert size={15} /><span>Analysis is unavailable.</span><button onClick={retry}>Retry <ArrowRight size={12} /></button></div>}
      {!metrics || !baseline || !comparison ? <p className="analysis-loading" role="status">{error ? 'Retry to calculate metrics.' : 'Calculating accessibility…'}</p> : <>
        <div className="reach-card">
          <span><Radar size={16} /> Destination reachability</span>
          <div className="reach-value">{metrics.reachability}<small>%</small><em className={delta < 0 ? 'negative' : ''}>{signed(delta, ' pp')}</em></div>
          <div className="reach-bar"><span style={{ width: metrics.reachability + '%' }} /><i style={{ left: baseline.reachability + '%' }} aria-hidden="true" /></div>
          <div className="reach-context"><b>{metrics.reachable} of {metrics.total} destinations</b><span>Baseline {baseline.reachability}%</span></div>
        </div>
        <table className="comparison-table" aria-label="Before and after infrastructure comparison">
          <thead><tr><th scope="col">Metric</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
        </table>
        <div className="comparison-deltas">
          <div><span>Relative reachability change</span><b>{signed(comparison.relative_reachability_change, '%')}</b></div>
          <div><span>Average trip change</span><b>{signed(comparison.average_distance_change, ' m')}</b></div>
          <div title="Average change across destinations reachable both before and after"><span>Trip change for shared destinations</span><b>{signed(comparison.shared_distance_change, ' m')}</b></div>
        </div>
        <div className="unreachable-list gained">
          <h3><TrendingUp size={15} /> Newly accessible</h3>
          {comparison.newly_accessible.length
            ? comparison.newly_accessible.map(id => <span key={id}><DoorOpen size={13} />{nodes[id].label}</span>)
            : <small>None in this scenario</small>}
        </div>
        {metrics.inaccessible.length > 0 && <div className="unreachable-list">
          <h3><TriangleAlert size={15} /> Unreachable destinations</h3>
          {metrics.inaccessible.map(id => <span key={id}><DoorOpen size={13} />{nodes[id].label}</span>)}
        </div>}
      </>}
    </aside>
  )
}

function impactText(feature: FeatureImpact) {
  const values = []
  if (feature.lost.length) values.push(feature.lost.length + (feature.lost.length === 1 ? ' destination' : ' destinations') + (feature.available ? ' lost when unavailable' : isProposal(feature.type) ? ' gained when installed' : ' recovered when restored'))
  if (feature.detours) values.push(feature.detours + (feature.detours === 1 ? ' route' : ' routes') + ' · +' + feature.average_detour + ' m average detour')
  return values.length ? values.join(' · ') : 'No impact on reachable destinations or distances'
}

export function Dependencies({ result, loading }: AnalysisProps) {
  const impacts = result?.current.impacts ?? []
  const activeEvidence = useSimulator(state => state.activeEvidenceSnapshot)
  const [selected, setSelected] = useState<string | null>(null)
  const endurance = useSimulator(state => state.mobility.endurance.max_distance !== null)
  const shown = impacts.filter(feature => feature.type === 'elevator' || feature.evidence_state || feature.lost.length ||
    !feature.available && !isProposal(feature.type) && (endurance || !isRestArea(feature.type)))
  return (
    <section className="panel dependencies" aria-label="Infrastructure dependencies" aria-busy={loading}>
      <div className="panel-heading">
        <span className="section-icon"><GitCompareArrows size={16} /></span><h2>Infrastructure dependencies</h2>
      </div>
      {!result && <p className="analysis-loading">Dependency results will appear here.</p>}
      {shown.map(feature => {
        const Icon = featureIcons[feature.type as keyof typeof featureIcons] ?? Unplug
        const expanded = selected === feature.id
        const edge = features.find(entry => entry.id === feature.id)!
        return <div className="dependency-item" key={feature.id}>
          <button className="dependency-row" aria-expanded={expanded} onClick={() => setSelected(expanded ? null : feature.id)}>
            <span className={'dependency-icon ' + (feature.available ? '' : 'negative')}><Icon size={16} /></span>
            <span><strong>{feature.label}</strong><small>{impactText(feature)}</small></span>
            <span className={'dependency-status ' + (!feature.available ? 'negative' : '')}>
              {feature.evidence_state ? <EvidenceBadge state={feature.evidence_state} community={hasCommunitySource(activeEvidence, feature.id)} /> : feature.available ? (feature.lost.length ? 'Critical' : 'Available') : featureStatus[feature.type][1]}
            </span>
            <ChevronDown size={15} className="dependency-chevron" />
          </button>
          {expanded && <div className="dependency-details">
            {feature.lost.length > 0 && <p>{feature.lost.map(id => nodes[id].label).join(', ')}</p>}
            <Control feature={edge} />
          </div>}
        </div>
      })}
      <div className="improvement-action"><span><ArrowUpRight size={16} /> Test an improvement</span><div className="improvement-options">{features.filter(feature => isProposal(feature.type)).map(feature => <Control key={feature.id} feature={feature} />)}</div></div>
    </section>
  )
}
