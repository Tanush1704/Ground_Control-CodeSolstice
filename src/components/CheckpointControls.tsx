import { CircleHelp, LocateFixed, MapPin, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { adjacent, atCheckpoint, landmarkLabel, landmarkName, landmarks, recoveryReasons, type RecoveryReason } from '../simulation/checkpoints'
import { featureById, features } from '../simulation/mall'
import { useSimulator } from '../simulation/store'

function RecoveryDialog({ help, close }: { help: boolean; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const initial = useSimulator.getState()
  const [reason, setReason] = useState<RecoveryReason>(help ? 'missed' : 'unexpected')
  const [node, setNode] = useState(initial.confirmed && initial.confirmationCurrent ? initial.confirmed : '')
  const [approach, setApproach] = useState('')
  const [affected, setAffected] = useState('')
  const [extraWalking, setExtraWalking] = useState('')
  const { recover, busy, message } = useSimulator(useShallow(state => ({ recover: state.recover, busy: state.recoveryBusy, message: state.recoveryMessage })))
  const neighbours = adjacent(node)
  const knownApproach = node && atCheckpoint(initial.motion, node) ? initial.motion.previous : undefined
  const needsLink = reason === 'blocked' || reason === 'turn'
  const needsTarget = needsLink || reason === 'elevator'
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await recover({ reason, node, previous: approach || undefined, affected: affected || undefined, extraWalking: Number(extraWalking) })) close()
  }
  return <dialog ref={dialog} className="checkpoint-dialog" aria-labelledby="checkpoint-dialog-title" aria-describedby="checkpoint-dialog-help" onCancel={event => {
    event.preventDefault()
    if (!busy) close()
  }}>
    <form onSubmit={event => void submit(event)}>
      <div className="panel-heading"><span className="section-icon"><MapPin size={18} /></span><h2 id="checkpoint-dialog-title">{help ? 'I’m stuck' : 'Confirm or correct your landmark'}</h2></div>
      <p id="checkpoint-dialog-help">Choose a landmark you can identify. GroundControl checks the remaining route using your current walking progress.</p>
      {help && <label>What happened?<select aria-label="What happened?" value={reason} onChange={event => { setReason(event.target.value as RecoveryReason); setAffected('') }}>
        {Object.entries(recoveryReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      <label>Current landmark<select aria-label="Current landmark" required value={node} onChange={event => { setNode(event.target.value); setApproach(''); setAffected('') }}>
        <option value="">Choose a landmark</option>
        {Object.keys(landmarks).map(id => <option key={id} value={id}>{landmarkLabel(id)}</option>)}
      </select></label>
      {node && <label>Approach direction<select aria-label="Approach direction" value={approach} onChange={event => setApproach(event.target.value)}>
        <option value="">{knownApproach ? 'Simulated approach from ' + landmarkLabel(knownApproach) : 'I don’t know'}</option>
        {neighbours.map(id => <option key={id} value={id}>From {landmarkLabel(id)}</option>)}
      </select></label>}
      {needsTarget && <label>{reason === 'elevator' ? 'Unavailable elevator' : reason === 'turn' ? 'Turn toward' : 'Blocked connection toward'}
        <select aria-label={reason === 'elevator' ? 'Unavailable elevator' : reason === 'turn' ? 'Turn toward' : 'Blocked connection toward'} required value={affected} onChange={event => setAffected(event.target.value)} disabled={needsLink && !node}>
          <option value="">Choose a connection</option>
          {reason === 'elevator'
            ? features.filter(feature => feature.type === 'elevator').map(feature => <option value={feature.id} key={feature.id}>{feature.label}</option>)
            : neighbours.map(id => <option value={id} key={id}>{landmarkLabel(id)}</option>)}
        </select>
      </label>}
      <details><summary>Add walking since the estimate</summary>
        <label>Additional walking (m)<input aria-label="Additional walking (m)" type="number" min="0" max="1000" step="0.1" value={extraWalking} onChange={event => setExtraWalking(event.target.value)} /></label>
        <p>Location correction never resets your walking allowance.</p>
      </details>
      {reason === 'turn' && node && !approach && !knownApproach && <p role="status">Select your approach so the simulator can identify which turn failed.</p>}
      {message && <p role="status">{message}</p>}
      <div className="checkpoint-actions">
        <button type="button" className="resilience-button" disabled={busy} onClick={close}>Cancel</button>
        <button className="checkpoint-primary" disabled={busy || !node || (needsTarget && !affected) || (reason === 'turn' && !approach && !knownApproach)}>
          {busy ? 'Checking route…' : help ? 'Confirm location and check recovery' : 'Confirm landmark'}
        </button>
      </div>
    </form>
  </dialog>
}

export function CheckpointControls({ id }: { id?: string }) {
  const [dialog, setDialog] = useState<'help' | 'confirm' | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const { confirmation, estimated, waypoint, busy, pause, message, disruption, restDetour } = useSimulator(useShallow(state => ({
    confirmation: state.confirmed, waypoint: state.motion.node, disruption: state.disruption, restDetour: Boolean(state.recoveryRest),
    estimated: !state.confirmationCurrent,
    busy: state.loading || state.evidenceBusy || state.recoveryBusy,
    pause: state.pause, message: state.recoveryMessage,
  })))
  function open(kind: 'help' | 'confirm', button: HTMLButtonElement) {
    opener.current = button
    pause()
    setDialog(kind)
  }
  function close() {
    setDialog(null)
    requestAnimationFrame(() => opener.current?.focus())
  }
  const affected = disruption?.affectedLink?.map(landmarkName).join(' → ')
    || disruption?.features.map(id => featureById[id]?.label).filter(Boolean).join(', ')
  return <section id={id} tabIndex={id ? -1 : undefined} className="checkpoint-controls" aria-label="Checkpoint location and recovery">
    <div className="checkpoint-location">
      {estimated ? <MapPin size={18} /> : <LocateFixed size={18} />}
      <div><strong>{estimated ? 'Simulated position estimate' : 'Confirmed landmark'}</strong>
        <small>{confirmation ? (estimated ? 'Last confirmed · ' : '') + landmarkLabel(confirmation)
        : 'Last simulated waypoint · ' + landmarkName(waypoint)}</small></div>
    </div>
    <div className="checkpoint-actions">
      <button className="resilience-button" disabled={busy} onClick={event => open('confirm', event.currentTarget)}>Confirm or correct landmark</button>
      <button className="checkpoint-primary" disabled={busy} onClick={event => open('help', event.currentTarget)}><CircleHelp size={17} /> I'm stuck</button>
    </div>
    {!dialog && (message || disruption) && <div className="checkpoint-result" role="status">
      {disruption && <strong><TriangleAlert size={15} aria-hidden="true" />
        {disruption.status === 'blocked' ? 'Recovery route unavailable' : restDetour ? 'Rest detour available' : 'Replacement route available'}</strong>}
      {affected && <p>Affected · {affected}</p>}
      {message ? <p>{message}</p> : disruption && <p>{disruption.status === 'rerouted'
        ? 'Checked from the visitor’s current position against this profile.' : 'Confirm a landmark to check recovery options.'}</p>}
    </div>}
    {dialog && <RecoveryDialog help={dialog === 'help'} close={close} />}
  </section>
}
