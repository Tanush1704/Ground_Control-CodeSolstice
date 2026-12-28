import { ArrowRight, Compass, TriangleAlert, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { featureById, mall } from '../simulation/mall'
import { useSimulator } from '../simulation/store'

export function ResilienceDemo({ step, next, close, benchmark }: { step: number; next: () => void; close: () => void; benchmark: () => void }) {
  const { loading, disruption } = useSimulator(useShallow(state => ({ loading: state.loading, disruption: state.disruption })))
  const content = [
    'The conventional shortcut uses the atrium passage, which has an unverified threshold. The most resilient verified route plans a stop at Garden seating with a usable backup.',
    'The visitor is travelling to Garden seating. Playback pauses at its approach so you can test a failure there.',
    'The visitor has reached the planned rest stop. Close it now to test the calculated fallback with the walking distance already used.',
    disruption
      ? 'The map keeps the original route visible. Compare the recovery distance and the new resting stop, then open the benchmark to see how the four strategies handle other failures.'
      : 'The visitor is waiting while the simulator recalculates the remaining journey.',
  ][step]

  return <section className="panel resilience-demo-panel" aria-label="What if something goes wrong?">
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><Compass size={17} /></span><h2>What if something goes wrong?</h2></div>
      <button className="icon-button" onClick={close} aria-label="Close resilience demo"><X size={17} /></button>
    </div>
    <div className="resilience-demo-body">
      <p>{content}</p>
      {step === 0 && <button className="resilience-button" disabled={loading} onClick={next}>Walk to Garden seating <ArrowRight size={14} /></button>}
      {step === 2 && <button className="resilience-button" onClick={next}><TriangleAlert size={14} /> Close {featureById[mall.resilienceDemo.failure].label}</button>}
      {step === 3 && <button className="resilience-button" onClick={benchmark}>View benchmark <ArrowRight size={14} /></button>}
    </div>
  </section>
}
