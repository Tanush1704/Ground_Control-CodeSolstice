import { lazy, StrictMode, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Box, ChartNoAxesCombined, CircleHelp, FlaskConical, Layers3, MapPin, Play, Route } from 'lucide-react'
import { AnalysisSummary, Dependencies, InfrastructureControls, useAnalysis } from './components/Infrastructure'
import { Planner } from './components/Planner'
import { useSimulator } from './simulation/store'
import './styles.css'

const Viewport = lazy(() => import('./components/Viewport'))

function App() {
  const [mode, setMode] = useState<'navigation' | 'analysis'>('navigation')
  const [demoRevision, setDemoRevision] = useState(0)
  const reset = useSimulator(state => state.reset)
  const loadDemo = useSimulator(state => state.scenario)
  const navigation = mode === 'navigation'
  const analysis = useAnalysis(!navigation)

  useEffect(reset, [reset])

  const description = navigation
    ? 'Compare routes and see how accessibility changes the journey.'
    : 'Measure reachability and test the impact of infrastructure changes.'

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <a href="./" className="brand" aria-label="AccessLens home" onClick={event => { event.preventDefault(); setMode('navigation') }}>
            <span className="brand-mark"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 2.75 8.1 4.65v9.2L12 21.25 3.9 16.6V7.4L12 2.75Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round"/><path d="m4.1 7.5 7.9 4.6 7.9-4.6M12 12.15v8.85M8.1 5.05l8 4.6v4" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            <span>Access<span>Lens</span><small>Accessibility digital twin</small></span>
          </a>
          <nav className="mode-nav" aria-label="Application mode">
            <button aria-current={navigation ? 'page' : undefined} onClick={() => setMode('navigation')}><Route size={16} /><span>Navigation Simulator</span></button>
            <button aria-current={!navigation ? 'page' : undefined} onClick={() => setMode('analysis')}><ChartNoAxesCombined size={17} /><span>Infrastructure Analysis</span></button>
          </nav>
          <button className="demo-button" onClick={() => { loadDemo(); setMode('navigation'); setDemoRevision(revision => revision + 1) }}><Play size={13} fill="currentColor" /><span>Load demo</span></button>
        </div>
      </header>
      <main className="workspace">
        <section className="intro" aria-labelledby="page-title">
          <div>
            <div className="location"><MapPin size={13} /><span>Indoor environment</span></div>
            <h1 id="page-title">Grandview Mall</h1>
            <p>{description}</p>
          </div>
          <div className="model-info">
            <span><Layers3 size={15} /> 2 floors</span>
            <span><FlaskConical size={15} /> Synthetic model</span>
          </div>
        </section>
        <div className="simulation-layout">
          {navigation ? <Planner /> : <div className="analysis-column"><AnalysisSummary {...analysis} /><Dependencies {...analysis} /></div>}
          <div className="viewport-column">
            <Suspense fallback={<div className="stage loading-scene" role="status"><Box size={22} /> Loading mall model…</div>}>
              <Viewport navigation={navigation} demoRevision={demoRevision} metrics={navigation || analysis.error ? undefined : analysis.result?.current} />
            </Suspense>
            <InfrastructureControls />
          </div>
        </div>
        <footer className="app-footer">
          <span><span className="footer-dot" /> AccessLens simulation</span>
          <span><CircleHelp size={13} /> Synthetic layout and assumptions for demonstration only</span>
        </footer>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
