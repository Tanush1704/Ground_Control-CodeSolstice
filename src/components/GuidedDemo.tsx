import { ArrowLeft, ArrowRight, Check, Compass, X } from 'lucide-react'

export const demoSteps = [
  { title: 'Meet the visitor', description: 'A wheelchair user arrives at the main entrance of Grandview Mall.', next: 'Select Cinema' },
  { title: 'Head to the cinema', description: 'The cinema is on the first floor. Review the selected journey in the route planner.', next: 'Compare routes' },
  { title: 'Compare the two routes', description: 'The dashed conventional route takes the stairs. The accessible route uses the West elevator.', next: 'Enter first person' },
  { title: 'See from the wheelchair', description: 'The visitor travels to the first waypoint. Follow the green line and the next-turn cue.', next: 'Disable West elevator' },
  { title: 'West elevator outage', description: 'The visitor holds position while GroundControl calculates a new route from the next safe waypoint.', next: 'Follow the reroute' },
  { title: 'Take the East elevator route', description: 'The visitor begins the alternate journey. The route planner explains why the journey changed.', next: 'Show heatmap' },
  { title: 'See how the outage affects the mall', description: 'The Limited category highlights routes with a substantial detour or dependence on a single lift or ramp.', next: 'Disable East elevator' },
  { title: 'Both elevators are offline', description: 'The first floor is unreachable from the entrance for this visitor. The route planner explains the stop.', next: 'Restore and add ramp' },
  { title: 'Restore service and add the lounge ramp', description: 'Both elevators are online. The proposed ramp gives the visitor an accessible route to the quiet lounge.', next: 'View comparison' },
  { title: 'Measure the improvement', description: 'Compare the original and modified mall to see which destinations opened and which links remain critical.', next: 'Finish demo' },
] as const

export function GuidedDemo({ step, busy, onStep, onClose }: { step: number; busy: boolean; onStep: (step: number) => void; onClose: () => void }) {
  const entry = demoSteps[step]
  const last = step === demoSteps.length - 1
  return (
    <section className="panel guided-tour" aria-label="Experience the Difference">
      <span className="guided-icon"><Compass size={21} /></span>
      <div className="guided-copy" aria-live="polite">
        <div className="guided-progress"><span>Experience the Difference</span><span>Step {step + 1} of {demoSteps.length}</span></div>
        <h2>{entry.title}</h2>
        <p>{entry.description}</p>
      </div>
      <div className="guided-actions">
        <button className="icon-button" aria-label="Previous step" title="Previous step" disabled={step === 0 || busy} onClick={() => onStep(step - 1)}>
          <ArrowLeft size={15} />
        </button>
        <button className="primary-button" disabled={busy} onClick={last ? onClose : () => onStep(step + 1)}>
          {entry.next}{last ? <Check size={15} /> : <ArrowRight size={15} />}
        </button>
      </div>
      <button className="guided-close" aria-label="Exit guided demo" title="Exit guided demo" onClick={onClose}><X size={16} /></button>
    </section>
  )
}
