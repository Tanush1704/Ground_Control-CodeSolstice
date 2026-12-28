import { ChevronDown, CircleHelp, Clock3, GitCompareArrows, OctagonX, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { addEvidence, advanceEvidence, demoTime, evidenceLabels, exampleEvidence, type EvidenceState } from '../simulation/evidence'
import { communityEvidenceLabel } from '../simulation/community'
import { landmarkLabel } from '../simulation/checkpoints'
import { defaultFeatures, featureById, features, isMall } from '../simulation/mall'
import { useSimulator } from '../simulation/store'

const icons: Record<EvidenceState, LucideIcon> = {
  verified: ShieldCheck, stale: Clock3, unavailable: OctagonX, unknown: CircleHelp, conflicting: GitCompareArrows,
}
const formatTime = (time: string) => new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

export function EvidenceBadge({ state, community = false }: { state: EvidenceState; community?: boolean }) {
  const Icon = community && state === 'verified' ? CircleHelp : icons[state]
  return <span className="evidence-badge" data-evidence={community && state === 'verified' ? 'unknown' : state}>
    <Icon size={13} aria-hidden="true" />{(community && communityEvidenceLabel(state)) || evidenceLabels[state]}
  </span>
}

export function EvidencePanel() {
  const { input, snapshot, selected, select, update, busy, error, changes } = useSimulator(useShallow(state => ({
    input: state.evidence, snapshot: state.evidenceSnapshot, selected: state.selectedEvidence, select: state.selectEvidence,
    update: state.setEvidence, busy: state.evidenceBusy, error: state.evidenceError, changes: state.changes,
  })))
  const [expanded, setExpanded] = useState(false)
  const record = selected ? snapshot?.features[selected] : undefined
  const current = record?.observations[0]
  const closed = selected && !(changes[selected] ?? defaultFeatures[selected])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const feature = String(data.get('evidence-fixture'))
    const source = String(data.get('evidence-source')).trim()
    const base = input ?? { as_of: isMall ? demoTime : new Date().toISOString(), monitored: [], observations: [] }
    if (!source || !featureById[feature] || base.observations.length >= 200) return
    const recorded = advanceEvidence(base, -Number(data.get('evidence-age'))).as_of
    const uncertainty = String(data.get('evidence-uncertainty'))
    void update(addEvidence(base, {
      feature_id: feature, source, available: data.get('evidence-status') === 'available', observed_at: recorded,
      valid_for_seconds: 60 * Number(data.get('evidence-validity')),
      ...(uncertainty ? { uncertainty_metres: Number(uncertainty) } : {}),
    }), 'Simulated observation added.').then(done => {
      if (done) select(feature)
    })
  }

  return <section id="environmental-evidence" className="panel evidence-panel" aria-label="Environmental evidence" aria-busy={busy}>
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><ShieldCheck size={17} /></span><h2>Environmental evidence</h2></div>
      <span className="evidence-model-label">{isMall ? 'Simulated observations' : 'Dataset and scenario observations'}</span>
    </div>
    {isMall && !input && <button className="resilience-button" disabled={busy}
      onClick={() => void update(exampleEvidence(), 'Simulated observations loaded.')}>Load example observations</button>}
    {(input || snapshot) && <>
      {input && <div className="evidence-clock">
        <span><Clock3 size={14} /> Simulated time <b>{formatTime(input.as_of)}</b></span>
        <div>
          {[5, 30].map(minutes => <button className="resilience-button" key={minutes} disabled={busy}
            onClick={() => void update(advanceEvidence(input, minutes), 'Simulated time advanced.')}>+{minutes} min</button>)}
          <button className="resilience-button" disabled={busy} onClick={() => void update(null, 'Simulation evidence cleared.')}>Clear</button>
        </div>
      </div>}
      <div className="evidence-status-grid" aria-label="Monitored infrastructure">
        {Object.entries(snapshot?.features ?? {}).map(([id, detail]) => <button key={id} aria-pressed={selected === id}
          onClick={() => select(id)}><strong>{featureById[id].label}</strong><EvidenceBadge state={detail.state} /></button>)}
      </div>
      {selected && record && <div className="evidence-details" aria-label="Observation details" aria-live="polite">
        <h3>{featureById[selected].label}</h3>
        <dl>
          <div><dt>Operational status</dt><dd>{closed ? 'Closed in scenario' : record.state === 'verified' ? 'Reported operational' : record.state === 'unavailable' ? 'Reported unavailable' : 'Uncertain'}</dd></div>
          <div><dt>Last observation</dt><dd>{current ? formatTime(current.observed_at) : 'No observation yet'}</dd></div>
          <div><dt>Source</dt><dd>{current?.source ?? '—'}</dd></div>
          {current?.scanner && <>
            <div><dt>Review</dt><dd>Visitor confirmed · {current.scanner.input === 'sample' ? 'sample image' : current.scanner.input === 'upload' ? 'uploaded photo' : 'camera capture'}</dd></div>
            <div><dt>Confirmed landmark</dt><dd>{landmarkLabel(current.scanner.landmark_id)}</dd></div>
          </>}
          <div><dt>Evidence validity</dt><dd>{current ? Math.round(current.valid_for_seconds / 60) + ' min · until ' +
            formatTime(new Date(Date.parse(current.observed_at) + current.valid_for_seconds * 1000).toISOString()) : '—'}</dd></div>
          {current?.uncertainty_metres != null && <div><dt>Measurement uncertainty</dt><dd>±{current.uncertainty_metres} m</dd></div>}
        </dl>
        {record.state === 'conflicting' && <ul className="evidence-sources">{record.observations.map((report, index) =>
          <li key={index}>{report.source} · {report.available ? 'Operational' : 'Unavailable'}</li>)}</ul>}
      </div>}
    </>}
    {error && <p role="status" className="fallback-warning">{error}</p>}
    <details className="mobility-disclosure evidence-editor" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Add simulated observation <ChevronDown size={14} /></summary>
      <form className="evidence-form" onSubmit={submit}>
        <label className="mobility-field"><span>Infrastructure</span><select key={selected} name="evidence-fixture" defaultValue={selected ?? (isMall ? 'west_lift' : features[0]?.id)}>
          {features.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <label className="mobility-field"><span>Reported status</span><select name="evidence-status"><option value="available">Operational</option><option value="unavailable">Unavailable</option></select></label>
        <label className="mobility-field"><span>Simulated source</span><input name="evidence-source" type="text" defaultValue="Simulated inspection" required maxLength={100} pattern=".*\S.*" /></label>
        <label className="mobility-field"><span>Observation age (min)</span><input name="evidence-age" type="number" defaultValue="0" min="0" max="525600" required /></label>
        <label className="mobility-field"><span>Valid for (min)</span><input name="evidence-validity" type="number" defaultValue="60" min="1" max="525600" required /></label>
        <label className="mobility-field"><span>Uncertainty (m, optional)</span><input name="evidence-uncertainty" type="number" min="0" max="100" step=".01" /></label>
        <button className="resilience-button" type="submit" disabled={busy || (input?.observations.length ?? 0) >= 200}>Save observation</button>
        {(input?.observations.length ?? 0) >= 200 && <small>The simulation holds up to 200 observations. Clear it to start a new scenario.</small>}
      </form>
    </details>
  </section>
}
