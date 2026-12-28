import { MapPin, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useSimulator } from '../simulation/store'

export function CheckpointDemo({ close, benchmark }: { close: () => void; benchmark: () => void }) {
  const [step, setStep] = useState(0)
  const { blocked, busy, message } = useSimulator(useShallow(state => ({
    blocked: !state.routes?.accessible, busy: state.loading || state.recoveryBusy || state.evidenceBusy, message: state.recoveryMessage,
  })))
  useEffect(() => {
    if (step !== 1) return
    const stop = useSimulator.subscribe(state => {
      if (state.motion.node !== 'south') return
      state.pause()
      setStep(2)
    })
    useSimulator.getState().play()
    return stop
  }, [step])
  const copy = [
    'Start at Main entrance and head toward the atrium. The camera shows simulated movement.',
    'Approaching the first checkpoint…',
    'You missed the reception checkpoint. The location is still an estimate. Look for the reception sign, then confirm where you are.',
    'Reception is confirmed. Report that the West elevator is unavailable and check for a verified route from here.',
    'Follow the new route via the East elevator to the cinema. The recovery started from the confirmed landmark.',
  ]
  async function next() {
    if (step === 0) { setStep(1); return }
    const state = useSimulator.getState()
    const completed = step === 2
      ? await state.recover({ reason: 'missed', node: 'south' })
      : await state.recover({ reason: 'elevator', node: 'south', affected: 'west_lift' })
    const current = useSimulator.getState()
    if (completed && current.routes?.accessible && (step === 2 || current.routes.accessible.legs.some(leg => leg.elevator === 'east_lift'))) setStep(step + 1)
  }
  return <section className="panel resilience-demo-panel" aria-labelledby="checkpoint-demo-title">
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><MapPin size={19} /></span><h2 id="checkpoint-demo-title">What if I get lost?</h2></div>
      <button className="resilience-button" aria-label="Close checkpoint demo" onClick={close}><X size={16} /></button>
    </div>
    <p>{copy[step]}</p>
    {step > 1 && message && blocked && <p role="status">{message}</p>}
    <div className="checkpoint-actions">
      {step < 4 && <button className="checkpoint-primary" disabled={busy || step === 1 || step === 0 && blocked} onClick={() => void next()}>
        {['Walk to reception', 'Walking…', 'Confirm Atrium reception', 'Report West elevator outage'][step]}
      </button>}
      {step === 4 && <><button className="checkpoint-primary" onClick={() => useSimulator.getState().play()}>Play recovered route</button>
        <button className="resilience-button" onClick={benchmark}>Checkpoint benchmark</button></>}
    </div>
  </section>
}
