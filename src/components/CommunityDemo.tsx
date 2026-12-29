import { useEffect, useRef, useState } from 'react'
import { getReportEvaluation, type ReportEvaluation } from '../simulation/api'
import { communityEvidenceLabel } from '../simulation/community'
import { evidenceLabels, type EvidenceState } from '../simulation/evidence'
import { featureById } from '../simulation/mall'

const stateLabel = (state: EvidenceState | null) => state ? communityEvidenceLabel(state) ?? evidenceLabels[state] : 'Unmonitored'

export function CommunityDemo() {
  const [result, setResult] = useState<ReportEvaluation | null>(null)
  const [status, setStatus] = useState<'idle' | 'running' | 'failed'>('idle')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function evaluate() {
    const request = new AbortController()
    controller.current = request
    setStatus('running')
    try {
      const evaluation = await getReportEvaluation(request.signal)
      if (!request.signal.aborted) { setResult(evaluation); setStatus('idle') }
    } catch {
      if (!request.signal.aborted) setStatus('failed')
    }
  }

  return <details id="report-walkthrough" className="mobility-disclosure">
    <summary>Cross-session demonstration and evidence checks</summary>
    <ol className="community-demo-steps">
      <li>In this tab, choose Main entrance to Cinema with the manual wheelchair profile. Turn on community reports in navigation.</li>
      <li><a href="#community-reports" target="_blank" rel="noopener">Open a second session in a new tab</a>. Submit a five-minute outage at the ground-floor West elevator lobby with source “Demo visitor”. The submission is saved in this server’s report history.</li>
      <li>Return to the first session. Watch for the report on the map, or select Refresh reports. With the East elevator open, the planner can use it instead.</li>
    </ol>
    <button type="button" className="resilience-button" disabled={status === 'running'} onClick={() => void evaluate()}>
      {status === 'running' ? 'Evaluating…' : 'Run isolated evidence checks'}
    </button>
    {status === 'failed' && <p role="status">The checks could not run. Try again.</p>}
    {result && <div aria-live="polite">
      <p>{result.passed} of {result.rows.length} checks passed · {result.false_clears} false clears · {result.violations} route constraint violations</p>
      <div className="benchmark-scroll" role="region" aria-label="Evidence reliability results" tabIndex={0}>
        <table className="comparison-table benchmark-table">
          <thead><tr>{['Scenario', 'Expected', 'Observed', 'Route', 'Result', 'Compute'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{result.rows.map(row => <tr key={row.label}>
            <th scope="row">{row.label}</th><td>{stateLabel(row.expected_state)}</td><td>{stateLabel(row.state)}</td>
            <td>{row.lift ? featureById[row.lift].label : 'No route'}{row.route_changed ? '' : ' · unchanged'}</td>
            <td>{row.matched ? 'Passed' : 'Failed'}{row.duplicates ? ' · retry deduplicated' : ''}</td><td>{row.latency_ms} ms</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mobility-hint">Fixed simulated reports and temporary SQLite files. Route changes are relative to the baseline without saved reports. Compute time covers saved evidence resolution and route selection. Report sources are self-reported.</p>
    </div>}
  </details>
}
