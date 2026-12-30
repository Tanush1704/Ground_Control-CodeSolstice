import { SharedReportWriteDisabled } from '../simulation/api'
import { MessageSquare } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { scannerLandmarks } from '../scanner/review'
import { landmarkLabel } from '../simulation/checkpoints'
import { reportTypes, type ReportType } from '../simulation/community'
import { featureById, isMall } from '../simulation/mall'
import { useCommunitySubmission } from '../simulation/useCommunitySubmission'
import { useSimulator } from '../simulation/store'
import { CommunityDemo } from './CommunityDemo'
import { EvidenceBadge } from './EvidencePanel'

const showTime = (value: string) => new Date(value).toLocaleString()

export function CommunityReports({ personal = false }: { personal?: boolean }) {
  const { reports, snapshot, busy, error, enabled, checking, routeError, selected, select, toggle, refresh } = useSimulator(useShallow(state => ({
    reports: state.communityReports, snapshot: state.communitySnapshot, busy: state.communityBusy, error: state.communityError,
    enabled: state.useSavedReports, checking: state.evidenceBusy, routeError: state.evidenceError,
    selected: state.selectedCommunity, select: state.selectCommunity, toggle: state.setSavedReports, refresh: state.refreshCommunity,
  })))
  const [landmark, setLandmark] = useState('')
  const [feature, setFeature] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const submission = useCommunitySubmission()
  const currentReports = reports.filter(report => featureById[report.feature_id] && scannerLandmarks[report.landmark_id]?.includes(report.feature_id))
  const visible = selected ? currentReports.filter(report => report.feature_id === selected) : currentReports.slice(0, 4)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!feature || saving) return
    const form = new FormData(event.currentTarget)
    setSaving(true)
    setMessage('')
    try {
      const result = await submission.save({
        landmark_id: landmark, feature_id: feature, observation_type: form.get('type') as ReportType,
        source: String(form.get('source')).trim(), valid_for_seconds: Number(form.get('validity')) * 60,
      })
      setMessage(result.duplicate ? 'This observation was already saved. Its original expiry is unchanged.' : 'Community report saved.')
      setLandmark('')
      setFeature('')
    } catch (issue) {
      setMessage(issue instanceof SharedReportWriteDisabled ? issue.message : 'Could not save the report. Check the source and try again.')
    } finally {
      setSaving(false)
    }
  }

  return <section id="community-reports" className="panel evidence-panel" aria-labelledby="community-title">
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><MessageSquare size={17} /></span><h2 id="community-title" tabIndex={-1}>Community reports</h2></div>
      <button className="resilience-button" disabled={busy} onClick={() => void refresh()}>Refresh reports</button>
    </div>
    <p>{personal ? 'Shared reports apply to this building. Source labels are self-reported.' : 'Demo reports persist for this building across Guest Mode sessions only.'}</p>
    {!personal && <label className="scanner-check"><input type="checkbox" checked={enabled} disabled={checking}
      onChange={event => void toggle(event.target.checked)} /><span>Include community reports in navigation</span></label>}
    {enabled && !personal && <small>The simulation clock controls which saved reports navigation uses when local evidence is active.</small>}
    {checking && <p role="status">Checking evidence…</p>}
    {routeError && <p role="status">{routeError}</p>}
    {error && <p role="status">Refresh failed. Any results shown are from the last successful refresh.</p>}
    {selected && <div className="checkpoint-actions">
      <strong>{featureById[selected].label}</strong>
      {snapshot?.features[selected] && <EvidenceBadge state={snapshot.features[selected].state} community />}
      <button className="resilience-button" onClick={() => select(null)}>Show recent reports</button>
    </div>}
    {visible.length > 0 ? <ul className="community-list" aria-label="Recent community observations">{visible.map(report => {
      const state = snapshot?.features[report.feature_id]?.state
      const expired = snapshot && Date.parse(report.expires_at) <= Date.parse(snapshot.as_of)
      return <li key={report.id}>
        <strong>{featureById[report.feature_id].label} · {reportTypes[report.observation_type]}</strong>
        <small>{landmarkLabel(report.landmark_id)} · {report.source}</small>
        <small>Observed {showTime(report.observed_at)} · {expired ? 'Expired' : 'Expires'} {showTime(report.expires_at)}</small>
        {state && <EvidenceBadge state={state} community />}
      </li>
    })}</ul> : <p>{busy && !snapshot ? 'Loading reports…' : 'No recent reports to display.'}</p>}
    <details className="mobility-disclosure evidence-editor">
      <summary>Submit a community report</summary>
      <form className="evidence-form" onSubmit={event => void submit(event)}>
        <fieldset disabled={saving}>
          <label className="mobility-field"><span>Report landmark</span><select aria-label="Report landmark" required value={landmark}
            onChange={event => { setLandmark(event.target.value); setFeature('') }}>
            <option value="">Choose a landmark</option>
            {Object.keys(scannerLandmarks).map(id => <option key={id} value={id}>{landmarkLabel(id)}</option>)}
          </select></label>
          <label className="mobility-field"><span>Affected feature</span><select aria-label="Affected feature" required disabled={!landmark} value={feature}
            onChange={event => setFeature(event.target.value)}>
            <option value="">Choose a feature</option>
            {scannerLandmarks[landmark]?.map(id => <option value={id} key={id}>{featureById[id].label}</option>)}
          </select></label>
          <label className="mobility-field"><span>Observation type</span><select aria-label="Observation type" name="type">
            {Object.entries(reportTypes).map(([type, label]) => <option value={type} key={type}>{label}</option>)}
          </select></label>
          {personal ? <input type="hidden" name="source" value="Visitor observation" /> : <label className="mobility-field"><span>Source label</span><input aria-label="Source label" name="source" required maxLength={100} pattern=".*\S.*" defaultValue="Visitor observation" /></label>}
          <label className="mobility-field"><span>Validity</span><select aria-label="Validity" name="validity" defaultValue="15">
            {[5, 15, 30].map(minutes => <option value={minutes} key={minutes}>{minutes} minutes</option>)}
          </select></label>
          <button className="checkpoint-primary" disabled={!feature}>{saving ? 'Saving…' : 'Save report'}</button>
        </fieldset>
      </form>
    </details>
    {message && <p role="status">{message}</p>}
    {!personal && isMall && <CommunityDemo />}
  </section>
}
