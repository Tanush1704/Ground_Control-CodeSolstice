import { ArrowRight, GitBranch, Route, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { landmarkName } from '../simulation/checkpoints'
import { featureById, isMall } from '../simulation/mall'
import { strategies, type FailureCheck } from '../simulation/resilience'
import { hasCommunitySource } from '../simulation/community'
import { EvidenceBadge } from './EvidencePanel'
import { useSimulator } from '../simulation/store'

const delta = (value: number) => value === 0 ? '0 m' : (value > 0 ? '+' : '−') + Math.abs(value).toFixed(1) + ' m'

function Check({ item, preview }: { item: FailureCheck; preview: () => void }) {
  const community = useSimulator(state => Object.keys(item.recovery_evidence?.features ?? {})
    .some(id => hasCommunitySource(state.activeEvidenceSnapshot, id)))
  return <li className="fallback-check">
    <strong>{item.index === 0 ? 'From the planning point' : item.waypoint}</strong>
    {item.walking_since_rest > 0 && <span>{item.walking_since_rest.toFixed(1)} m since the last rest</span>}
    {item.recovery_distance !== null
      ? <>{item.recovery_evidence?.status === 'verified' && (community ? <small>Includes community evidence</small> : <EvidenceBadge state="verified" />)}<span>Verified fallback · {item.recovery_distance.toFixed(1)} m remaining · {delta(item.additional_distance ?? 0)}</span>
        <button onClick={preview}><Route size={13} /> Show fallback</button></>
      : <span className="fallback-warning">{item.reason}</span>}
  </li>
}

export function ResiliencePanel({ showBenchmark }: { showBenchmark: () => void }) {
  const { routes, preview, setPreview, disruption, assessmentOffset, index, loading, error } = useSimulator(useShallow(state => ({
    routes: state.routes, preview: state.preview, setPreview: state.setPreview, disruption: state.disruption,
    assessmentOffset: state.assessmentOffset, index: state.motion.index, loading: state.loading, error: state.error,
  })))
  const report = routes?.resilience
  const failures = report?.failures.filter(failure => failure.last_use + assessmentOffset >= index) ?? []
  const count = failures.filter(failure => failure.single_point).length

  return <section className="panel resilience-panel" aria-label="Journey resilience" aria-busy={loading}>
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><ShieldCheck size={17} /></span><h2>Journey resilience</h2></div>
      {isMall && <button className="resilience-button" onClick={showBenchmark}>View benchmark <ArrowRight size={14} /></button>}
    </div>
    {disruption && <div className={'incident-summary ' + disruption.status} aria-live="polite">
      <div><TriangleAlert size={16} /><strong>{disruption.affectedLink?.map(landmarkName).join(' → ') || disruption.features.map(id => featureById[id].label).join(', ')}</strong></div>
      <span>{disruption.status === 'blocked' ? 'No verified recovery from the visitor’s position.'
        : 'Replanned from the visitor’s position' + (disruption.additional === null
          ? '.' : ` · ${delta(disruption.additional)} versus the original remaining route`)}</span>
    </div>}
    {loading && <p className="mobility-hint">Checking failures at route waypoints…</p>}
    {!loading && !report && <p className="mobility-hint">{error || (routes?.accessible ? 'Fallback assessment unavailable for this itinerary.' : 'A verified route is needed to assess fallbacks.')}</p>}
    {report && <>
      <p className="resilience-rationale"><b>{strategies[report.strategy]}</b> · {report.rationale}</p>
      <div className="resilience-metrics">
        <span><GitBranch size={14} /> {failures.length} dependencies ahead</span>
        <span className={count ? 'fallback-warning' : ''}><TriangleAlert size={14} /> {count} with no fallback at a tested point</span>
      </div>
      {preview && <div className="preview-banner"><span>Previewing {preview.label}</span><button onClick={() => setPreview(null)} aria-label="Clear fallback preview"><X size={16} /></button></div>}
      {!!failures.length && <div className="failure-list">
        {failures.map(failure => <details key={failure.id} className="mobility-disclosure">
          <summary>
            {failure.single_point ? <TriangleAlert size={15} /> : <ShieldCheck size={15} />}
            <strong>{failure.label}</strong>
            <span className={failure.single_point ? 'fallback-warning' : ''}>{failure.single_point ? 'Single point at some waypoints' : 'Verified fallback'}</span>
          </summary>
          <ul>{failure.checks.map(check => <Check key={check.index} item={check} preview={() => {
            if (!check.recovery_nodes) return
            setPreview({ nodes: check.recovery_nodes, label: failure.label.toLowerCase() + ' recovery' })
            document.querySelector('.stage')?.scrollIntoView({ block: 'nearest' })
          }} />)}</ul>
        </details>)}
      </div>}
    </>}
  </section>
}
