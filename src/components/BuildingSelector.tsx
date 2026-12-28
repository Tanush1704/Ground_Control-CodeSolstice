import { lazy, Suspense, useEffect, useState } from 'react'
import { activeBuilding, buildingId, buildingUrl, exportBuilding, getBuilding, getBuildings, importBuilding, switchBuilding, type BuildingSummary } from '../simulation/building'

const BuildingEditor = lazy(() => import('./BuildingEditor'))

export function BuildingSelector({ compare }: { compare: () => void }) {
  const params = new URLSearchParams(window.location.search)
  const guided = params.get('walkthrough') === 'floor-plan'
  const openEditor = params.get('editor') === '1'
  const document = activeBuilding?.document
  const [catalog, setCatalog] = useState<BuildingSummary[]>([])
  const [editing, setEditing] = useState(openEditor)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void getBuildings().then(rows => { if (active) setCatalog(rows) })
      .catch(() => { if (active) setError('The building catalog could not be loaded.') })
    return () => { active = false }
  }, [])
  async function load(file: File) {
    setBusy(true)
    setError('')
    try {
      if (file.size > 30_000_000) throw new Error('Choose a building JSON file under 30 MB.')
      const document = JSON.parse(await file.text())
      switchBuilding((await importBuilding(document)).id)
    } catch (issue) {
      setError(issue instanceof SyntaxError ? 'This file is not valid JSON.' : issue instanceof Error ? issue.message : 'Import failed.')
    } finally { setBusy(false) }
  }
  async function startWalkthrough() {
    setBusy(true)
    setError('')
    try {
      const { document } = await getBuilding('academic')
      if (!document) throw new Error('The academic example is unavailable.')
      const draft = { ...document, name: 'Northbridge walkthrough',
        connections: document.connections.map(edge => edge.id === 'teaching_lift'
          ? { ...edge, measurement: 'estimated' } : edge) }
      const { id } = await importBuilding(draft)
      const url = buildingUrl(id)
      url.searchParams.set('walkthrough', 'floor-plan')
      url.searchParams.set('editor', '1')
      window.location.assign(url)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The walkthrough could not start.')
      setBusy(false)
    }
  }
  const academic = catalog.some(item => item.id === 'academic')
  return <><section className="panel building-selector" aria-label="Building catalog">
    <label>Building <select aria-label="Building" value={buildingId()} onChange={event => switchBuilding(event.target.value)}>
      {(catalog.length ? catalog : [{ id: buildingId(), name: activeBuilding?.layout.name ?? 'Grandview Mall' }])
        .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label className="resilience-button">Import building JSON
      <input className="building-file" type="file" accept=".json,application/json" aria-label="Import building JSON" disabled={busy}
        onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void load(file); event.currentTarget.value = '' }} />
    </label>
    <button className="resilience-button" aria-expanded={editing} onClick={() => setEditing(open => !open)}>{document ? 'Edit building' : 'New building'}</button>
    {document && <button className="resilience-button" onClick={() => exportBuilding(document)}>Export building JSON</button>}
    {(busy || error) && <p role="status">{busy ? 'Validating building…' : error}</p>}
    {document && <p>{document.provenance}</p>}
    {activeBuilding?.warnings.map(warning => <p key={warning} role="status">{warning}</p>)}
  </section>
  {(academic || guided) && <details className="panel building-demo" open={guided || undefined}>
    <summary>From floor plan to accessible journey</summary>
    {guided ? <>
      <p>In the editor, open Teaching lift under Selected connection. The fictional survey lists a 1.10 m doorway. Change its measurement status from estimated to measured and save.</p>
      <p>Compare the Manual wheelchair and Powered wheelchair profiles. The manual profile fits the Teaching lift. The powered profile uses the longer Public lift route.</p>
      <div className="checkpoint-actions">
        {!editing && <button className="resilience-button" onClick={() => setEditing(true)}>Open walkthrough editor</button>}
        <button className="resilience-button" onClick={compare}>Compare walkthrough routes</button>
      </div>
    </> : <>
      <p>Import a copy of the synthetic academic floor plan and configure a lift measurement before comparing routes.</p>
      <button className="resilience-button" disabled={busy} onClick={() => void startWalkthrough()}>Import academic walkthrough</button>
    </>}
  </details>}
  {editing && <Suspense fallback={<p role="status">Opening building editor…</p>}><BuildingEditor close={() => setEditing(false)} /></Suspense>}
  </>
}
