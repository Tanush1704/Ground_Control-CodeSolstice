import { RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getCheckpointBenchmark, type CheckpointBenchmarkResult } from '../simulation/api'
import { landmarkLabel } from '../simulation/checkpoints'

export function CheckpointBenchmark() {
  const [revision, setRevision] = useState(0)
  const [answer, setAnswer] = useState<{ revision: number; data: CheckpointBenchmarkResult | null }>()
  const data = answer?.revision === revision ? answer.data : undefined
  useEffect(() => {
    const controller = new AbortController()
    getCheckpointBenchmark(controller.signal)
      .then(data => { if (!controller.signal.aborted) setAnswer({ revision, data }) })
      .catch(() => { if (!controller.signal.aborted) setAnswer({ revision, data: null }) })
    return () => controller.abort()
  }, [revision])

  return <>
    <p>Fixed synthetic cases compare replanning from an assumed position with visitor-confirmed recovery. Both use the same disruption reports and mobility limits. Every result is checked against the actual simulated landmark.</p>
    <div className="benchmark-toolbar">
      <b>{data ? `${data.scenarios.length} checkpoint scenarios` : 'Checkpoint recovery scenarios'}</b>
      <button className="resilience-button" disabled={data === undefined} onClick={() => setRevision(value => value + 1)}><RotateCcw size={14} /> Run benchmark again</button>
    </div>
    {data === undefined && <p role="status">Running checkpoint scenarios…</p>}
    {data === null && <p role="status">Benchmark unavailable. Run it again to retry.</p>}
    {data && <>
      <div className="benchmark-scroll" role="region" aria-label="Checkpoint recovery metrics" tabIndex={0}>
        <table className="comparison-table benchmark-table">
          <thead><tr>{['Strategy', 'Recovered', 'Rest option', 'Stranded', 'Wrong origin', 'Violations', 'Unneeded replans', 'Mean compute'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{data.strategies.map(row => <tr key={row.id}><th scope="row">{row.label}</th><td>{row.recovered} / {data.scenarios.length}</td>
            <td>{row.assisted_rest}</td><td>{row.stranded}</td><td>{row.wrong_origin}</td><td>{row.violations}</td>
            <td>{row.unnecessary}</td><td>{row.ms} ms</td></tr>)}</tbody>
        </table>
      </div>
      <p className="mobility-hint">A journey is stranded when it cannot reach its original destination. A verified seat is counted separately. A replan is unnecessary when the remaining route is still feasible.</p>
      <details className="mobility-disclosure benchmark-details">
        <summary>Checkpoint scenario results</summary>
        <div className="benchmark-scroll" role="region" aria-label="Individual checkpoint scenarios" tabIndex={0}>
          <table className="comparison-table benchmark-table">
            <thead><tr><th scope="col">Scenario</th>{data.strategies.map(row => <th key={row.id} scope="col">{row.label}</th>)}</tr></thead>
            <tbody>{data.scenarios.map(scenario => <tr key={scenario}><th scope="row">{scenario}</th>
              {data.runs.filter(run => run.scenario === scenario).map(run =>
                <td key={run.id}>{run.recovered ? 'Recovered' : run.assisted_rest ? 'Verified rest option' : run.wrong_origin ? 'Wrong origin' : 'Stranded'}{run.violations > 0 ? ` · ${run.violations} violations` : ''}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
      <details className="mobility-disclosure benchmark-details">
        <summary>Audit of the six V3.5 stranded journeys</summary>
        <p>Uses the original cases, event positions, remaining endurance, and evidence. A verified rest option does not complete the journey.</p>
        <ul>{data.audit.map(row => <li key={row.scenario}><strong>{row.scenario} · {landmarkLabel(row.waypoint)}</strong><br />{row.message}</li>)}</ul>
      </details>
    </>}
  </>
}
