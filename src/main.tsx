import { lazy, StrictMode, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Box, ChartNoAxesCombined, CircleHelp, Compass, FlaskConical, Layers3, Play, Route } from 'lucide-react'
import { AccountAccess } from './components/AccountAccess'
import { AnalysisSummary, Dependencies, InfrastructureControls, useAnalysis } from './components/Infrastructure'
import { CheckpointDemo } from './components/CheckpointDemo'
import { Benchmark } from './components/Benchmark'
import { ResilienceDemo } from './components/ResilienceDemo'
import { ResiliencePanel } from './components/ResiliencePanel'
import { EvidenceDemo, evidenceDemoScenario } from './components/EvidenceDemo'
import { BuildingSelector } from './components/BuildingSelector'
import { activeBuilding } from './simulation/building'
import { CommunityReports } from './components/CommunityReports'
import { EvidencePanel } from './components/EvidencePanel'
import { GuidedDemo } from './components/GuidedDemo'
import { ProfileComparison } from './components/ProfileComparison'
import { Planner } from './components/Planner'
import { demoTime, type EvidenceInput } from './simulation/evidence'
import { isMall, mall, type CameraMode, type Profile } from './simulation/mall'
import { motionFloor } from './simulation/motion'
import { useSimulator } from './simulation/store'
import './styles.css'

const AccessibilityScanner = lazy(() => import('./components/AccessibilityScanner'))
const Viewport = lazy(() => import('./components/Viewport'))

function App() {
  const scannerOpener = useRef<HTMLElement | null>(null)
  const [scanner, setScanner] = useState<'scanner' | 'demo' | null>(null)
  const [guide, setGuide] = useState<number | null>(null)
  const [mode, setMode] = useState<'navigation' | 'analysis' | 'benchmark'>('navigation')
  const [evidenceStep, setEvidenceStep] = useState<number | null>(null)
  const [benchmarkView, setBenchmarkView] = useState<'disruptions' | 'evidence' | 'checkpoints'>('disruptions')
  const [checkpoints, setCheckpoints] = useState(false)
  const [resilienceStep, setResilienceStep] = useState<number | null>(null)
  const [compare, setCompare] = useState(false)
  const [heatmap, setHeatmap] = useState(false)
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview')
  const [demoRevision, setDemoRevision] = useState(0)
  const routeLoading = useSimulator(state => state.loading)
  const reset = useSimulator(state => state.reset)
  const loadDemo = useSimulator(state => state.scenario)
  const navigation = mode === 'navigation'
  const analysis = useAnalysis(mode === 'analysis')

  useEffect(reset, [reset])
  useEffect(() => { document.title = "GroundControl | " + mall.name }, [])

  useEffect(() => {
    const poll = () => { if (!document.hidden) void useSimulator.getState().refreshCommunity() }
    poll()
    const timer = window.setInterval(poll, 30_000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [])

  function loadPreset() {
    setScanner(null)
    setCheckpoints(false)
    setEvidenceStep(null)
    setResilienceStep(null)
    setCompare(false)
    loadDemo()
    setMode('navigation')
    setCameraMode('overview')
    setHeatmap(false)
    setDemoRevision(revision => revision + 1)
  }

  function loadEndurance() {
    setScanner(null)
    setCheckpoints(false)
    setEvidenceStep(null)
    setResilienceStep(null)
    useSimulator.getState().enduranceScenario()
    setGuide(null)
    setMode('navigation')
    setCompare(false)
    setCameraMode('overview')
    setHeatmap(false)
    setDemoRevision(revision => revision + 1)
  }

  function loadResilience() {
    setScanner(null)
    setCheckpoints(false)
    setEvidenceStep(null)
    useSimulator.getState().resilienceScenario()
    setGuide(null)
    setCompare(false)
    setMode('navigation')
    setCameraMode('overview')
    setHeatmap(false)
    setResilienceStep(0)
    setDemoRevision(revision => revision + 1)
    requestAnimationFrame(() => document.querySelector('.resilience-demo-panel')?.scrollIntoView({ block: 'nearest' }))
  }

  function showBenchmark(view: typeof benchmarkView = 'disruptions') {
    setBenchmarkView(view)
    setMode('benchmark')
  }

  function loadCheckpoints() {
    loadPreset()
    setGuide(null)
    setCameraMode('first')
    setCheckpoints(true)
    const state = useSimulator.getState()
    state.setSpeed(4)
    state.setStrategy('shortest')
    requestAnimationFrame(() => document.getElementById('checkpoint-demo-title')?.scrollIntoView({ block: 'nearest' }))
  }

  function loadScanner(demo: boolean) {
    scannerOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (demo) {
      loadPreset()
      setGuide(null)
      const independent: EvidenceInput = {
        as_of: demoTime,
        monitored: ['east_lift'],
        observations: [{ feature_id: 'east_lift', available: true, observed_at: demoTime,
          source: 'Simulated independent inspection', valid_for_seconds: 3600 }],
      }
      void useSimulator.getState().setEvidence(independent, 'Independent East elevator inspection loaded.', true)
    }
    setScanner(demo ? 'demo' : 'scanner')
    setMode('navigation')
  }

  function closeScanner() {
    setScanner(null)
    requestAnimationFrame(() => scannerOpener.current?.focus())
  }

  function loadEvidence() {
    loadPreset()
    setGuide(null)
    setEvidenceStep(0)
    void useSimulator.getState().setEvidence(evidenceDemoScenario(), 'Evidence demo loaded.', true)
    requestAnimationFrame(() => document.getElementById('evidence-demo')?.scrollIntoView({ block: 'nearest' }))
  }

  function resilienceNext() {
    const state = useSimulator.getState()
    if (resilienceStep === 0) {
      setResilienceStep(1)
      if (state.status !== 'running') state.play()
    } else if (resilienceStep === 2) {
      setResilienceStep(3)
      const failure = mall.resilienceDemo.failure
      if (state.changes[failure] !== false) state.toggle(failure)
    }
  }

  useEffect(() => {
    if (resilienceStep !== 1) return
    const check = (state: ReturnType<typeof useSimulator.getState>) => {
      if (state.motion.node !== mall.resilienceDemo.at) return
      setResilienceStep(2)
      if (state.status === 'running') state.play()
    }
    return useSimulator.subscribe(check)
  }, [resilienceStep])

  function openStep(step: number) {
    setScanner(null)
    setCheckpoints(false)
    const state = useSimulator.getState()
    if (state.status === 'running') state.play()
    const wrongVisitor = state.start !== mall.demo.start || state.end !== mall.demo.end || state.profile !== mall.demo.profile
    const needsGround = step >= 4 && step <= 7 && motionFloor(state.motion) !== 0
    const restart = guide === null || step <= guide || wrongVisitor || needsGround
    if (restart) loadPreset()

    const store = useSimulator.getState()
    if (step === 1 && !restart) store.select({ end: mall.demo.end })
    if (step === 4 || restart && (step === 5 || step === 6)) {
      store.setInfrastructure({ west_lift: false }, 'West elevator closed.')
    } else if (step === 7) {
      store.setInfrastructure({ west_lift: false, east_lift: false }, 'Both elevators closed.')
    } else if (step === 8 || restart && step === 9) {
      store.setInfrastructure({ proposed_ramp: true }, 'Both elevators restored. Lounge ramp added.')
    }
    setGuide(step)
    setMode(step === 9 ? 'analysis' : 'navigation')
    setCameraMode(step === 3 || step === 4 ? 'first' : step === 5 ? 'follow' : 'overview')
    setHeatmap(step >= 6)
    if (step === 6) setDemoRevision(revision => revision + 1)
  }

  function toggleComparison() {
    if (!compare) requestAnimationFrame(() => document.querySelector('#profile-comparison-slot')?.scrollIntoView({ block: 'nearest' }))
    setCompare(value => !value)
  }

  function exploreProfile(profile: Profile, layer: 'route' | 'heatmap' | 'play') {
    useSimulator.getState().activateProfile(profile, layer === 'play')
    setMode('navigation')
    setCameraMode('overview')
    setHeatmap(layer === 'heatmap')
    setDemoRevision(revision => revision + 1)
    document.querySelector('.stage')?.scrollIntoView({ block: 'nearest' })
  }

  function closeGuide() {
    const simulation = useSimulator.getState()
    if (simulation.status === 'running') simulation.play()
    setGuide(null)
  }

  useEffect(() => {
    if (guide !== 3 && guide !== 5) return
    let startingNode: string | null = null
    let completed = false
    const preview = (state: ReturnType<typeof useSimulator.getState>) => {
      if (completed || state.loading || state.error || !state.routes?.accessible) return
      if (startingNode === null && state.motion.legs[state.motion.index]) {
        startingNode = state.motion.node
        state.setSpeed(guide === 3 ? .5 : 1)
        if (state.status !== 'running') state.play()
      } else if (startingNode !== null && startingNode !== state.motion.node) {
        completed = true
        if (state.status === 'running') state.play()
      }
    }
    const unsubscribe = useSimulator.subscribe(preview)
    preview(useSimulator.getState())
    return unsubscribe
  }, [guide])

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <a href="./" className="brand" aria-label="GroundControl home" onClick={event => { event.preventDefault(); setMode('navigation') }}>
            <span className="brand-mark"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 2.75 8.1 4.65v9.2L12 21.25 3.9 16.6V7.4L12 2.75Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round"/><path d="m4.1 7.5 7.9 4.6 7.9-4.6M12 12.15v8.85M8.1 5.05l8 4.6v4" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            <span>Ground<span>Control</span></span>
          </a>
          <nav className="mode-nav" aria-label="Application mode">
            <button aria-current={navigation ? 'page' : undefined} onClick={() => setMode('navigation')}><Route size={16} /><span>Navigation Simulator</span></button>
            <button aria-current={mode === 'analysis' ? 'page' : undefined} onClick={() => setMode('analysis')}><ChartNoAxesCombined size={17} /><span>Infrastructure Analysis</span></button>
          </nav>
          <div className="header-actions">
            <button className="demo-button" aria-label="Load demo" title="Load demo" onClick={() => { setGuide(null); loadPreset() }}><Play size={13} fill="currentColor" /><span>Load demo</span></button>
            {isMall && <button className="demo-button guided-launch" aria-label="Experience the Difference" onClick={() => openStep(0)}>
              <Compass size={15} /><span className="guided-desktop-label">Experience the Difference</span><span className="guided-mobile-label">Guided demo</span>
            </button>}
            <AccountAccess />
          </div>
        </div>
      </header>
      <main className="workspace">
        <section className="intro" aria-labelledby="page-title">
          <div>
            <h1 id="page-title">{mall.name}</h1>
          </div>
          <div className="model-info">
            <span><Layers3 size={15} /> {mall.floors.length} {mall.floors.length === 1 ? 'floor' : 'floors'}</span>
            <span><FlaskConical size={15} /> {activeBuilding?.document ? 'Configured model' : 'Synthetic model'}</span>
          </div>
        </section>
        <BuildingSelector compare={() => { if (!compare) toggleComparison(); setMode('navigation') }} />
        {guide !== null && <GuidedDemo step={guide} busy={routeLoading || guide === 9 && analysis.loading} onStep={openStep} onClose={closeGuide} />}
        {resilienceStep !== null && mode !== 'benchmark' && <ResilienceDemo step={resilienceStep}
          next={resilienceNext} close={() => setResilienceStep(null)} benchmark={() => showBenchmark()} />}
        {evidenceStep !== null && mode !== 'benchmark' && <EvidenceDemo step={evidenceStep}
          setStep={setEvidenceStep} close={() => setEvidenceStep(null)} benchmark={() => showBenchmark('evidence')} />}
        {checkpoints && navigation && <CheckpointDemo close={() => { useSimulator.getState().pause(); setCheckpoints(false) }} benchmark={() => showBenchmark('checkpoints')} />}
        {scanner && navigation && <Suspense fallback={<p role="status">Opening scanner…</p>}>
          <AccessibilityScanner key={scanner} demo={scanner === 'demo'} close={closeScanner} />
        </Suspense>}
        {mode === 'benchmark' ? <Benchmark initialView={benchmarkView} onBack={() => setMode('navigation')} /> : <div className="simulation-layout">
          {navigation ? <Planner compare={compare} toggleCompare={toggleComparison} loadEndurance={loadEndurance} loadResilience={loadResilience} loadEvidence={loadEvidence} loadCheckpoints={loadCheckpoints} loadScanner={loadScanner} /> : <div className="analysis-column"><AnalysisSummary {...analysis} /><Dependencies {...analysis} /></div>}
          <div className="viewport-column">
            <Suspense fallback={<div className="stage loading-scene" role="status"><Box size={22} /> Loading mall model…</div>}>
              <Viewport navigation={navigation} cameraMode={cameraMode} setCameraMode={setCameraMode} heatmap={heatmap} setHeatmap={setHeatmap} demoRevision={demoRevision} metrics={navigation || analysis.error ? undefined : analysis.result?.current} />
            </Suspense>
            <InfrastructureControls />
            <EvidencePanel />
            <CommunityReports />
            {navigation && <ResiliencePanel showBenchmark={() => showBenchmark()} />}
            <div id="profile-comparison-slot" hidden={!navigation || !compare}>
              {navigation && compare && <ProfileComparison explore={exploreProfile} />}
            </div>
          </div>
        </div>}
        <footer className="app-footer">
          <span><CircleHelp size={13} /> Synthetic layout and assumptions for demonstration only</span>
        </footer>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
