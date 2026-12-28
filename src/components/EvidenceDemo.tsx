import { ArrowRight, ShieldCheck, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { addEvidence, advanceEvidence, exampleEvidence, type EvidenceInput } from '../simulation/evidence'
import { useSimulator } from '../simulation/store'
import { EvidenceBadge } from './EvidencePanel'

const reportSource = 'Simulated maintenance log'
const corridorSource = 'Simulated facilities desk'

export function evidenceDemoScenario(): EvidenceInput {
  const input = exampleEvidence()
  return { ...input, observations: input.observations.filter(item => item.feature_id !== 'west_corridor' || item.available) }
}

const steps = [
  ['The West elevator report has expired.', 'The shorter route depends on the West elevator. The planner uses the recently verified East elevator.', 'Inspect the verified route', 'west_lift'],
  ['The verified route is slightly longer.', 'Compare the East elevator recommendation with the shorter path marked as an uncertain alternative.', 'Report a corridor conflict', 'east_lift'],
  ['The corridor reports disagree.', 'The West corridor becomes uncertain until the conflicting simulated observations are resolved.', 'Report a West elevator breakdown', 'west_corridor'],
  ['The West elevator is unavailable.', 'A current breakdown report blocks entry. Advance the simulation five minutes to its expiry.', 'Advance 5 minutes', 'west_lift'],
  ['The expired breakdown leaves uncertainty.', 'The West elevator stays out of verified routes until fresh confirmation arrives.', 'Confirm restored service', 'west_lift'],
  ['Fresh reports restore the West route.', 'The elevator and corridor now have current availability reports. The planner can recommend the West route again.', 'Close the West elevator', 'west_lift'],
  ['The East route remains available.', 'The active simulation closure takes precedence over the availability report. The verified East route is the recovery option.', 'View evidence benchmark', 'east_lift'],
] as const

export function EvidenceDemo({ step, setStep, close, benchmark }: {
  step: number; setStep: (step: number) => void; close: () => void; benchmark: () => void
}) {
  const { evidence, snapshot, pending, loading, select, update, toggle } = useSimulator(useShallow(state => ({
    evidence: state.evidence, snapshot: state.evidenceSnapshot, pending: state.evidenceBusy, loading: state.loading,
    select: state.selectEvidence, update: state.setEvidence, toggle: state.toggle,
  })))
  const [title, explanation, action, fixture] = steps[step]
  const state = snapshot?.features[fixture]?.state

  async function next() {
    if (!evidence) return
    let input = evidence
    const report = (feature_id: string, available: boolean, source: string, valid_for_seconds = 3600) =>
      ({ feature_id, available, source, observed_at: evidence.as_of, valid_for_seconds })
    if (step === 1) input = addEvidence(input, report('west_corridor', false, corridorSource))
    if (step === 2) input = addEvidence(input, report('west_lift', false, reportSource, 300))
    if (step === 3) input = advanceEvidence(input, 5)
    if (step === 4) {
      input = addEvidence(input, report('west_lift', true, reportSource))
      input = addEvidence(input, report('west_corridor', true, corridorSource))
    }
    if (step === 5 && useSimulator.getState().changes.west_lift !== false) toggle('west_lift')
    if (step === 6) { benchmark(); return }
    if (input !== evidence && !await update(input, 'Simulated evidence updated.')) return
    setStep(step + 1)
    select(steps[step + 1][3])
  }

  return <section id="evidence-demo" className="panel resilience-demo-panel" aria-label="Can you trust this route?">
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><ShieldCheck size={17} /></span><h2>Can you trust this route?</h2></div>
      <button className="icon-button" onClick={close} aria-label="Close evidence demo"><X size={17} /></button>
    </div>
    <div className="resilience-demo-body">
      <p><b>{title}</b> {explanation} {state && <EvidenceBadge state={state} />}</p>
      <button className="resilience-button" disabled={!evidence || pending || loading} onClick={() => void next()}>
        {action}<ArrowRight size={14} />
      </button>
    </div>
  </section>
}
