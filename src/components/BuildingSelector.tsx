import { ChevronDown, Map, Upload } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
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
  const tools = useRef<HTMLElement>(null)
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
    <label className="building-picker"><Map size={16} aria-hidden="true" /> <span>Building</span>
      <select aria-label="Building" value={buildingId()} onChange={event => switchBuilding(event.target.value)}>
        {(catalog.length ? catalog : [{ id: buildingId(), name: activeBuilding?.layout.name ?? 'Grandview Mall' }])
          .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <details className="building-tools" open={guided || undefined}>
      <summary ref={tools}>Building tools <ChevronDown size={15} aria-hidden="true" /></summary>
      <div className="building-tool-content">
        <div className="checkpoint-actions">
          <label className="scanner-upload"><Upload size={16} aria-hidden="true" /> <span>Import building JSON</span>
            <input type="file" accept=".json,application/json" aria-label="Import building JSON" disabled={busy}
              onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void load(file); event.currentTarget.value = '' }} />
          </label>
          <button className="resilience-button" aria-expanded={editing} aria-controls="active-building-editor"
            onClick={() => setEditing(open => !open)}>{document ? 'Edit building' : 'New building'}</button>
          {document && <button className="resilience-button" onClick={() => exportBuilding(document)}>Export building JSON</button>}
        </div>
        <p>Import a building dataset, or open the editor to add a floor-plan reference.</p>
        {document && <p className="building-provenance">{document.provenance}</p>}
        {(academic || guided) && <details className="building-demo mobility-disclosure" open={guided || undefined}>
          <summary>From floor plan to accessible journey <ChevronDown size={15} aria-hidden="true" /></summary>
          {guided ? <>
            <p>The fictional survey lists a 1.10 m Teaching lift doorway. Select that connection, change its measurement status to Measured, and save.</p>
            <p>Compare how the manual and powered wheelchair profiles use different lifts.</p>
            <div className="checkpoint-actions">
              {!editing && <button className="resilience-button" onClick={() => setEditing(true)}>Open walkthrough editor</button>}
              <button className="resilience-button" onClick={compare}>Compare walkthrough routes</button>
            </div>
          </> : <>
            <p>Import a synthetic academic model, record a lift measurement and compare routes.</p>
            <button className="resilience-button" disabled={busy} onClick={() => void startWalkthrough()}>Import academic walkthrough</button>
          </>}
        </details>}
      </div>
    </details>
    {busy && <p role="status">Validating building…</p>}
    {error && <p className="building-validation" role="alert">{error}</p>}
    {activeBuilding?.warnings.map(warning => <p className="building-validation" key={warning} role="status">{warning}</p>)}
  </section>
  <div id="active-building-editor" hidden={!editing}>
    {editing && <Suspense fallback={<p role="status">Opening building editor…</p>}><BuildingEditor close={() => {
      setEditing(false)
      requestAnimationFrame(() => tools.current?.focus())
    }} /></Suspense>}
  </div>
  </>
}
