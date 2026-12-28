import { useEffect, useState } from 'react'
import {
  ArrowDownUp, ArrowRight, ArrowUpRight, BarChart3, ChevronDown, CircleAlert, Construction,
  DoorOpen, GitCompareArrows, Plus, Radar, Route, SlidersHorizontal, TrendingUp, TriangleAlert, Unplug,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { getAnalysis, type AnalysisResult, type FeatureImpact } from '../simulation/api'
import { defaultFeatures, features, nodes, profiles, type Feature } from '../simulation/mall'
import { useSimulator } from '../simulation/store'

const featureIcons = { elevator: ArrowDownUp, corridor: Route, ramp: TrendingUp, obstacle: Construction, proposed: Plus }
const featureStatus: Record<string, [string, string]> = {
  elevator: ['Online', 'Offline'], corridor: ['Open', 'Blocked'], ramp: ['Open', 'Closed'],
  obstacle: ['Clear', 'Obstructed'], proposed: ['Installed', 'Proposed'],
}

function Control({ feature }: { feature: Feature }) {
  const { available, toggle, loading } = useSimulator(useShallow(state => ({
    available: state.changes[feature.id] ?? defaultFeatures[feature.id], toggle: state.toggle, loading: state.loading,
  })))
  const Icon = featureIcons[feature.type as keyof typeof featureIcons] ?? Unplug
  const state = featureStatus[feature.type][available ? 0 : 1]
  const action = available ? feature.type === 'obstacle' ? 'Obstruct' : feature.type === 'proposed' ? 'Remove' : 'Disable' : feature.type === 'proposed' ? 'Add' : 'Restore'
  return (
    <button
      type="button"
      className={'feature-control ' + (!available && feature.type !== 'proposed' ? 'offline' : '')}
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
  const active = features.filter(feature => (changes[feature.id] ?? feature.available) !== feature.available).length
  return (
    <section className="panel infrastructure-controls" aria-label="Infrastructure controls">
      <div className="infrastructure-row">
        <div className="infrastructure-title"><SlidersHorizontal size={17} /><h2>Infrastructure controls</h2></div>
        <div className="quick-controls">{features.filter(feature => feature.type === 'elevator').map(feature => <Control key={feature.id} feature={feature} />)}</div>
        <button className="more-button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="additional-controls">
          {expanded ? 'Fewer controls' : 'More controls'}{active > 0 && <span className="changed-count">{active}</span>}<ChevronDown size={15} />
        </button>
      </div>
      {expanded && <div className="additional-controls" id="additional-controls">{features.filter(feature => feature.type !== 'elevator').map(feature => <Control key={feature.id} feature={feature} />)}</div>}
    </section>
  )
}

export function useAnalysis(enabled: boolean) {
  const { start, profile, changes } = useSimulator(useShallow(state => ({ start: state.start, profile: state.profile, changes: state.changes })))
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [retries, setRetries] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    getAnalysis({ start, profile, changes }, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data)
    }).catch(() => {
      if (!controller.signal.aborted) setError(true)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [enabled, start, profile, changes, retries])
  return { result, error, loading, retry: () => setRetries(previous => previous + 1) }
}

type AnalysisProps = ReturnType<typeof useAnalysis>
const formatted = (value: number | null, unit: string) => value === null ? '—' : value + unit

export function AnalysisSummary({ result, loading, error, retry }: AnalysisProps) {
  const { start, profile } = useSimulator(useShallow(state => ({ start: state.start, profile: state.profile })))
  const metrics = result?.current
  const baseline = result?.baseline
  const delta = metrics && baseline ? Math.round((metrics.reachability - baseline.reachability) * 10) / 10 : 0
  return (
    <aside className="panel analysis-summary" aria-label="Analysis results" aria-busy={loading}>
      <div className="panel-heading">
        <span className="section-icon"><BarChart3 size={18} /></span><h2>Accessibility impact</h2>
      </div>
      <p className="analysis-origin">From {nodes[start].label?.toLowerCase()} · {profiles.find(item => item.id === profile)?.label.toLowerCase()}</p>
      {error && <div className="route-note danger"><CircleAlert size={15} /><span>Analysis is unavailable.</span><button onClick={retry}>Retry <ArrowRight size={12} /></button></div>}
      {!metrics || !baseline ? <p className="analysis-loading" role="status">{error ? 'Start FastAPI to calculate metrics.' : 'Calculating accessibility…'}</p> : <>
        <div className="reach-card">
          <span><Radar size={16} /> Destination reachability</span>
          <div className="reach-value">{metrics.reachability}<small>%</small>{delta !== 0 && <em className={delta < 0 ? 'negative' : ''}>{delta > 0 ? '+' : ''}{delta} pp</em>}</div>
          <div className="reach-bar"><span style={{ width: metrics.reachability + '%' }} /></div>
          <div className="reach-context"><b>{metrics.reachable} of {metrics.total} destinations</b><span>Baseline {baseline.reachability}%</span></div>
        </div>
        <dl className="metrics-list">
          <div><dt>Average accessible trip</dt><dd>{formatted(metrics.average_distance, ' m')}</dd><small>Baseline {formatted(baseline.average_distance, ' m')}</small></div>
          <div><dt>Extra distance vs. shortest</dt><dd>{formatted(metrics.additional_distance, ' m')}</dd><small>Baseline {formatted(baseline.additional_distance, ' m')}</small></div>
          <div><dt>Inaccessible destinations</dt><dd>{metrics.inaccessible.length}</dd><small>Baseline {baseline.inaccessible.length}</small></div>
          <div><dt>Critical bottlenecks</dt><dd>{metrics.critical_count}</dd><small>Baseline {baseline.critical_count}</small></div>
        </dl>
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
  if (feature.lost.length) values.push(feature.lost.length + (feature.available ? ' destinations lost on failure' : ' destinations recovered when restored'))
  if (feature.detours) values.push(feature.detours + (feature.detours === 1 ? ' route' : ' routes') + ' · +' + feature.average_detour + ' m average detour')
  return values.length ? values.join(' · ') : 'No impact on reachable destinations or distances'
}

export function Dependencies({ result, loading }: AnalysisProps) {
  const impacts = result?.current.impacts ?? []
  const [selected, setSelected] = useState<string | null>(null)
  const shown = impacts.filter(feature => feature.type === 'elevator' || feature.lost.length || !feature.available && feature.type !== 'proposed')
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
              {feature.available ? (feature.lost.length ? 'Critical' : 'Available') : featureStatus[feature.type][1]}
            </span>
            <ChevronDown size={15} className="dependency-chevron" />
          </button>
          {expanded && <div className="dependency-details">
            {feature.lost.length > 0 && <p>{feature.lost.map(id => nodes[id].label).join(', ')}</p>}
            <Control feature={edge} />
          </div>}
        </div>
      })}
      <div className="improvement-action"><span><ArrowUpRight size={16} /> Test an improvement</span><Control feature={features.find(feature => feature.id === 'proposed_ramp')!} /></div>
    </section>
  )
}
