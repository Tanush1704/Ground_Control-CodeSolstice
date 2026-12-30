import { ArrowLeft, BarChart3, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CheckpointBenchmark } from './CheckpointBenchmark'
import { EvidenceBenchmark } from './EvidenceBenchmark'
import { getBenchmark, type BenchmarkResult } from '../simulation/api'

const show = (value: number | null, unit: string) => value === null ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + unit

type View = 'disruptions' | 'evidence' | 'checkpoints'

export function Benchmark({ onBack, initialView = 'disruptions' }: { onBack: () => void; initialView?: View }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const [view, setView] = useState(initialView)
  const [revision, setRevision] = useState(0)
  const [answer, setAnswer] = useState<{ revision: number; data: BenchmarkResult | null }>()
  const data = answer?.revision === revision ? answer.data : undefined

  useEffect(() => {
    if (view !== 'disruptions') return
    const controller = new AbortController()
    getBenchmark(controller.signal)
      .then(data => { if (!controller.signal.aborted) setAnswer({ revision, data }) })
      .catch(() => { if (!controller.signal.aborted) setAnswer({ revision, data: null }) })
    return () => controller.abort()
  }, [revision, view])

  return <section className="panel benchmark" aria-label="Routing benchmark" aria-busy={view === 'disruptions' && data === undefined}>
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><BarChart3 size={19} /></span><h2 ref={heading} tabIndex={-1}>Routing benchmarks</h2></div>
      <button className="resilience-button" onClick={onBack}><ArrowLeft size={14} /> Simulator</button>
    </div>
    <p className="benchmark-method">Reproducible scenarios in the synthetic Grandview model.</p>
    <div className="benchmark-mode" role="group" aria-label="Benchmark scenarios">
      <button className="resilience-button" aria-pressed={view === 'disruptions'} onClick={() => setView('disruptions')}>Disruptions</button>
      <button className="resilience-button" aria-pressed={view === 'evidence'} onClick={() => setView('evidence')}>Evidence</button>
      <button className="resilience-button" aria-pressed={view === 'checkpoints'} onClick={() => setView('checkpoints')}>Checkpoints</button>
    </div>
    {view === 'checkpoints' ? <CheckpointBenchmark /> : view === 'evidence' ? <EvidenceBenchmark /> : <>
    <p>Recovery counts when both the approach and the remaining route fit the visitor’s mobility and walking requirements.</p>
    <div className="benchmark-toolbar">
      <b>{data ? `${data.scenarios.length} simulated disruptions` : 'Fixed simulated disruptions'}</b>
      <button className="resilience-button" disabled={data === undefined} onClick={() => setRevision(value => value + 1)}><RotateCcw size={14} /> Run benchmark again</button>
    </div>
    {data === undefined && <p role="status">Running the four strategies…</p>}
    {data === null && <p role="status">Benchmark unavailable. Run it again to retry.</p>}
    {data && <>
      <div className="benchmark-scroll" role="region" aria-label="Strategy metrics" tabIndex={0}>
        <table className="comparison-table benchmark-table">
          <thead><tr><th scope="col">Strategy</th><th scope="col">Recovered</th><th scope="col">Stranded</th>
            <th scope="col">Violations</th><th scope="col">Avg. recovery</th><th scope="col">Avg. extra</th><th scope="col">Avg. compute</th></tr></thead>
          <tbody>{data.strategies.map(row => <tr key={row.id} className={row.id === 'resilient' ? 'resilient-result' : ''}>
            <th scope="row">{row.label}</th><td>{row.recovered} / {data.scenarios.length}</td><td>{row.stranded}</td><td>{row.violations}</td>
            <td>{show(row.recovery_m, ' m')}</td><td>{show(row.additional_m, ' m')}</td><td>{show(row.planning_ms, ' ms')}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="mobility-hint">Recovery distances average successful journeys. Compute time measures initial planning and recovery on this machine. A journey can contain more than one distinct constraint violation.</p>
      <details className="mobility-disclosure benchmark-details">
        <summary>Scenario results and assumptions</summary>
        <p>Failures occur at the first approach to the affected fixture. If a route avoids the fixture, or the entrance closes behind the visitor, the change occurs after the first segment. Each strategy replans from its own simulated waypoint.</p>
        <div className="benchmark-scroll" role="region" aria-label="Individual scenarios" tabIndex={0}>
          <table className="comparison-table benchmark-table">
            <thead><tr><th scope="col">Disruption</th>{data.strategies.map(row => <th scope="col" key={row.id}>{row.label}</th>)}</tr></thead>
            <tbody>{data.scenarios.map(scenario => <tr key={scenario}><th scope="row">{scenario}</th>
              {data.runs.filter(run => run.scenario === scenario).map(run => <td key={run.strategy}>
                {run.recovered ? `Recovered · ${show(run.recovery_m, ' m')}` : 'Stranded'}
                {run.violations > 0 && ` · ${run.violations} ${run.violations === 1 ? 'violation' : 'violations'}`}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </>}
    </>}
  </section>
}
