import { RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getEvidenceBenchmark, type EvidenceBenchmarkResult } from '../simulation/api'

const time = (value: number | null) => value === null ? '—' : value.toFixed(2) + ' ms'

export function EvidenceBenchmark() {
  const [revision, setRevision] = useState(0)
  const [answer, setAnswer] = useState<{ revision: number; data: EvidenceBenchmarkResult | null }>()
  const data = answer?.revision === revision ? answer.data : undefined

  useEffect(() => {
    const controller = new AbortController()
    getEvidenceBenchmark(controller.signal).then(result => {
      if (!controller.signal.aborted) setAnswer({ revision, data: result })
    }).catch(() => {
      if (!controller.signal.aborted) setAnswer({ revision, data: null })
    })
    return () => controller.abort()
  }, [revision])

  return <div aria-label="Evidence benchmark results" aria-busy={data === undefined}>
    <p>Five strategies run the same synthetic trips and disruptions. Each proposed route is checked against recorded evidence, clearance, and remaining walking endurance.</p>
    <div className="benchmark-toolbar">
      <b>{data ? data.scenarios.length + ' reproducible evidence scenarios' : 'Fixed evidence scenarios'}</b>
      <button className="resilience-button" disabled={data === undefined} onClick={() => setRevision(value => value + 1)}><RotateCcw size={14} /> Run evidence benchmark again</button>
    </div>
    {data === undefined && <p role="status">Calculating evidence benchmark…</p>}
    {data === null && <p role="status">Benchmark unavailable. Run it again to retry.</p>}
    {data && <>
      <div className="benchmark-scroll" role="region" aria-label="Evidence strategy metrics" tabIndex={0}>
        <table className="comparison-table benchmark-table evidence-table">
          <thead><tr><th scope="col">Strategy</th><th scope="col">Verified trips</th><th scope="col">Uncertain routes</th>
            <th scope="col">Mobility violations</th><th scope="col">Recovered</th><th scope="col">Stranded</th>
            <th scope="col">Unneeded replans</th><th scope="col">Avg. routing</th><th scope="col">Avg. replanning</th></tr></thead>
          <tbody>{data.strategies.map(row => <tr key={row.id} className={row.id === 'evidence' ? 'resilient-result' : ''}>
            <th scope="row">{row.label}</th><td>{row.verified} / {data.scenarios.length}</td><td>{row.uncertain}</td><td>{row.violations}</td>
            <td>{row.recovered}</td><td>{row.stranded}</td><td>{row.unnecessary}</td><td>{time(row.planning_ms)}</td><td>{time(row.replanning_ms)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mobility-hint">Verified trips count the planned destination in each case. An unneeded replan leaves a usable itinerary when the changed fixture is outside it. Latency measures route calculations on this machine.</p>
      <details className="mobility-disclosure benchmark-details">
        <summary>Evidence scenario results</summary>
        <div className="benchmark-scroll" role="region" aria-label="Evidence scenario details" tabIndex={0}>
          <table className="comparison-table benchmark-table">
            <thead><tr><th scope="col">Scenario</th>{data.strategies.map(row => <th scope="col" key={row.id}>{row.label}</th>)}</tr></thead>
            <tbody>{data.scenarios.map(name => <tr key={name}><th scope="row">{name}</th>
              {data.runs.filter(run => run.scenario === name).map(run => <td key={run.strategy}>
                {run.recovered ? 'Recovered' : 'Stranded'}{run.uncertain ? ' · uncertain primary' : ''}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </>}
  </div>
}
