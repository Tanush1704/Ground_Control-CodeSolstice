import { ChevronDown, Layers3 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { activeBuilding, exportBuilding, importBuilding, switchBuilding, updateBuilding,
  type BuildingDocument, type BuildingNode, type BuildingFloor, type Connection, type Measurement } from '../simulation/building'
import { calibratedScale, readReference, referenceScale, type PlanPoint } from '../simulation/planReference'

const blank: BuildingDocument = { schema_version: 1, name: 'Untitled building', provenance: 'Manually authored plan',
  width: 24, depth: 18, floor_height: 4, floors: [{ id: 0, label: 'Ground floor' }], nodes: [], connections: [] }
const newId = (prefix: string) => prefix + '-' + crypto.randomUUID().slice(0, 8)
const qualities: Measurement[] = ['unknown', 'estimated', 'measured']
const kinds: BuildingNode['kind'][] = ['junction', 'entrance', 'destination', 'lift', 'rest']
const paths: Connection['kind'][] = ['corridor', 'door', 'elevator', 'ramp', 'stairs']
const step = .01

function NumberField({ label, value, update, min, max, increment = step }: {
  label: string; value?: number | null; update: (value: number | null) => void; min?: number; max?: number; increment?: number
}) {
  return <label>{label}<input aria-label={label} type="number" step={increment} min={min} max={max} value={value ?? ''}
    onChange={event => update(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null)} /></label>
}

function Quality({ value, update, label }: { value: Measurement; update: (value: Measurement) => void; label: string }) {
  return <label>{label}<select aria-label={label} value={value} onChange={event => update(event.target.value as Measurement)}>
    {qualities.map(quality => <option key={quality} value={quality}>{quality[0].toUpperCase() + quality.slice(1)}</option>)}
  </select></label>
}

export default function BuildingEditor({ close }: { close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const [doc, setDoc] = useState(() => structuredClone(activeBuilding?.document ?? blank))
  const [floor, setFloor] = useState(0)
  const [nodeId, setNodeId] = useState('')
  const [edgeId, setEdgeId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [mode, setMode] = useState<'select' | 'add' | 'move' | 'calibrate'>('select')
  const [points, setPoints] = useState<PlanPoint[]>([])
  const [distance, setDistance] = useState<number | null>(null)
  const [pdfPage, setPdfPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const level = doc.floors.find(item => item.id === floor)!
  const node = doc.nodes.find(item => item.id === nodeId)
  const edge = doc.connections.find(item => item.id === edgeId)
  const plan = level.plan
  const scale = plan ? referenceScale(plan, doc) : 0
  const width = Math.max(1, doc.width), depth = Math.max(1, doc.depth)
  const editable = activeBuilding?.revision != null
  const nodeById = new Map(doc.nodes.map(item => [item.id, item]))

  function editLevel(patch: Partial<BuildingFloor>) {
    setDoc(old => ({ ...old, floors: old.floors.map(item => item.id === floor ? { ...item, ...patch } : item) }))
  }

  function editNode(patch: Partial<BuildingNode>) {
    setDoc(old => ({ ...old, nodes: old.nodes.map(item => item.id === nodeId ? { ...item, ...patch } : item) }))
  }

  function editEdge(patch: Partial<Connection>) {
    setDoc(old => ({ ...old, connections: old.connections.map(item => item.id === edgeId ? { ...item, ...patch } : item) }))
  }

  function addNode(x = 0, z = 0) {
    const id = newId('node')
    setDoc(old => ({ ...old, nodes: [...old.nodes, { id, x, z, floor, label: 'New landmark', kind: 'junction', measurement: 'unknown' }] }))
    setNodeId(id)
    setMode('select')
  }

  function hit(event: MouseEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const x = Math.round(point.x * 100) / 100, z = Math.round(point.y * 100) / 100
    if (mode === 'calibrate') { setPoints(old => old.length === 2 ? [{ x, z }] : [...old, { x, z }]); return }
    if (Math.abs(x) > width / 2 || Math.abs(z) > depth / 2) return
    if (mode === 'add') addNode(x, z)
    if (mode === 'move' && node) { editNode({ x, z, floor }); setMode('select') }
  }

  async function upload(file: File) {
    setBusy(true)
    setMessage('')
    try {
      editLevel({ plan: await readReference(file, pdfPage) })
      setPoints([])
      setMode('select')
    } catch (issue) {
      setMessage(issue instanceof Error ? issue.message : 'Floor plan could not be read.')
    } finally { setBusy(false) }
  }

  function calibrate() {
    if (!plan || points.length !== 2 || distance === null) return
    setMessage('')
    try {
      editLevel({ plan: { ...plan, metres_per_pixel: calibratedScale(scale, points[0], points[1], distance) } })
      setPoints([])
      setMode('select')
      setMessage('Reference scale updated. Landmark coordinates and accessibility measurements are unchanged.')
    } catch (issue) { setMessage(issue instanceof Error ? issue.message : 'Calibration failed.') }
  }

  function connect(event: FormEvent) {
    event.preventDefault()
    if (!from || !to || from === to) return
    if (doc.connections.some(item => (item.source === from && item.target === to) || (item.target === from && item.source === to))) {
      setMessage('These landmarks are already connected.')
      return
    }
    const id = newId('path')
    setDoc(old => ({ ...old, connections: [...old.connections, {
      id, source: from, target: to, label: 'New connection', kind: 'corridor', available: true, measurement: 'unknown',
    }] }))
    setEdgeId(id)
    setMessage('')
  }

  async function save(copy: boolean) {
    setSaveError('')
    setBusy(true)
    setMessage('')
    try {
      const draft = copy && doc.name === activeBuilding?.document?.name ? { ...doc, name: doc.name.slice(0, 93) + ' (copy)' } : doc
      const result = editable && !copy ? await updateBuilding(activeBuilding!.id, activeBuilding!.revision!, doc) : await importBuilding(draft)
      switchBuilding(result.id)
    } catch (issue) {
      setSaveError(issue instanceof Error ? issue.message : 'The building could not be saved.')
    } finally { setBusy(false) }
  }

  const choices = doc.nodes.map(item => <option key={item.id} value={item.id}>{item.label} · {doc.floors.find(f => f.id === item.floor)?.label}</option>)
  const startTool = (next: typeof mode) => { setPoints([]); setMode(next); setMessage('') }

  return <section className="panel building-editor" aria-labelledby="building-editor-title">
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><Layers3 size={18} aria-hidden="true" /></span>
        <h2 id="building-editor-title" ref={heading} tabIndex={-1}>Building editor</h2></div>
      <button className="resilience-button" disabled={busy} onClick={close}>Close editor</button>
    </div>
    <details className="mobility-disclosure editor-metadata">
      <summary>Building details <span>{doc.name}</span><ChevronDown size={15} aria-hidden="true" /></summary>
      <fieldset disabled={busy} className="editor-fields">
      <label>Building name<input aria-label="Building name" maxLength={100} value={doc.name} onChange={e => setDoc({ ...doc, name: e.target.value })} /></label>
      <label>Data provenance<input aria-label="Data provenance" maxLength={400} value={doc.provenance} onChange={e => setDoc({ ...doc, provenance: e.target.value })} /></label>
      <NumberField label="Building width (m)" value={doc.width} update={value => setDoc({ ...doc, width: value ?? 0 })} min={1} max={500} />
      <NumberField label="Building depth (m)" value={doc.depth} update={value => setDoc({ ...doc, depth: value ?? 0 })} min={1} max={500} />
      <NumberField label="Floor height (m)" value={doc.floor_height} update={value => setDoc({ ...doc, floor_height: value ?? 0 })} min={2} max={8} />
      </fieldset>
    </details>
    <div className="editor-layout">
      <div className="editor-floor">
        <h3>Floor plan</h3>
        <fieldset disabled={busy} className="editor-fields">
          <label>Editor floor<select aria-label="Editor floor" value={floor} onChange={e => { setFloor(Number(e.target.value)); startTool('select') }}>
            {doc.floors.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label>Floor name<input aria-label="Floor name" value={level.label} onChange={e => editLevel({ label: e.target.value })} /></label>
          <button className="resilience-button" disabled={doc.floors.length >= 10} onClick={() => {
            const id = doc.floors.length
            setDoc({ ...doc, floors: [...doc.floors, { id, label: 'Level ' + id }] })
            setFloor(id); startTool('select')
          }}>Add floor</button>
        </fieldset>
        <details className="mobility-disclosure editor-reference">
          <summary>Floor-plan reference <ChevronDown size={15} aria-hidden="true" /></summary>
          <p>Use a PNG, JPEG or PDF as a placement guide. Choose a PDF page before uploading.</p>
          <fieldset disabled={busy} className="editor-fields">
            <NumberField label="PDF page" value={pdfPage} update={value => setPdfPage(value ?? 1)} min={1} increment={1} />
            <label>Floor plan reference<input aria-label="Floor plan reference" type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
              onChange={e => { const file = e.currentTarget.files?.[0]; if (file) void upload(file); e.currentTarget.value = '' }} /></label>
          </fieldset>
        </details>
        {plan && <p className="editor-scale"><strong>{plan.metres_per_pixel ? 'Calibrated scale' : 'Scale needs calibration'}</strong>
          {' · '}{plan.metres_per_pixel ? plan.metres_per_pixel.toPrecision(4) + ' m/pixel · ' : ''}{plan.source}</p>}
        <div className="checkpoint-actions">
          <button className="resilience-button" disabled={busy} aria-pressed={mode === 'add'} onClick={() => startTool('add')}>Place landmark on plan</button>
          <button className="resilience-button" disabled={!node || busy} aria-pressed={mode === 'move'} onClick={() => startTool('move')}>Move selected landmark</button>
          <button className="resilience-button" disabled={!plan || busy} aria-pressed={mode === 'calibrate'} onClick={() => startTool('calibrate')}>Mark scale points</button>
        </div>
        {mode !== 'select' && <p className="editor-instruction" role="status">{mode === 'calibrate'
          ? (points.length < 2 ? `Mark point ${points.length + 1} of 2 on the plan. Choose points with a known distance.` : 'Enter the known distance between the points.')
          : mode === 'move' ? 'Select the new position for this landmark.' : 'Select where to place the new landmark.'}</p>}
        <svg className="editor-plan" role="img" aria-label={level.label + " floor plan and placed graph"} viewBox={[-width / 2, -depth / 2, width, depth].join(' ')} onClick={hit}>
          <rect x={-width / 2} y={-depth / 2} width={width} height={depth} fill="#f5f3ed" />
          {plan && <image href={plan.image} width={plan.pixel_width * scale} height={plan.pixel_height * scale}
            x={-plan.pixel_width * scale / 2} y={-plan.pixel_height * scale / 2} opacity={.64} />}
          {doc.rooms?.filter(room => room.floor === floor).map(room => <rect key={room.id} x={room.x - room.width / 2} y={room.z - room.depth / 2}
            width={room.width} height={room.depth} fill="#dcd6f7" opacity={.45} />)}
          {doc.connections.map(link => {
            const a = nodeById.get(link.source), b = nodeById.get(link.target)
            if (!a || !b || a.floor !== floor || b.floor !== floor) return null
            return <line key={link.id} x1={a.x} y1={a.z} x2={b.x} y2={b.z} vectorEffect="non-scaling-stroke" strokeWidth={link.id === edgeId ? 4 : 2}
              stroke={link.measurement === 'measured' ? '#344c48' : '#92472e'} strokeDasharray={link.measurement === 'measured' ? undefined : '.3 .2'} />
          })}
          {doc.nodes.filter(item => item.floor === floor).map(item => <g key={item.id} onClick={event => {
            if (mode === 'select') { event.stopPropagation(); setNodeId(item.id) }
          }}><circle cx={item.x} cy={item.z} r={.23} fill={nodeId === item.id ? '#c5e86c' : '#344c48'} stroke="#344c48" strokeWidth={.06} />
            <text x={item.x + .32} y={item.z - .2} fontSize={.42} fill="#000">{item.label}</text></g>)}
          {points.map((point, index) => <circle key={index} cx={point.x} cy={point.z} r={.23} fill="#ff805c" />)}
        </svg>
        {mode === 'calibrate' && <div className="editor-fields">
          <NumberField label="Known distance (m)" value={distance} update={setDistance} min={.01} />
          <button className="checkpoint-primary" disabled={points.length !== 2 || !distance} onClick={calibrate}>Calibrate reference</button>
        </div>}
      </div>
      <div className="editor-properties">
        <h3>Navigation network</h3>
        <p className="editor-instruction">Landmarks mark recognizable places. Connections describe paths between them.</p>
        <fieldset disabled={busy}>
          <legend>Landmarks</legend>
          <div className="editor-fields">
            <label>Selected landmark<select aria-label="Selected landmark" value={nodeId} onChange={e => setNodeId(e.target.value)}><option value="">Choose</option>{choices}</select></label>
            <button className="resilience-button" onClick={() => addNode()}>Add landmark by coordinates</button>
            {node && <>
              <label>Landmark name<input aria-label="Landmark name" value={node.label} onChange={e => editNode({ label: e.target.value })} /></label>
              <label>Landmark type<select aria-label="Landmark type" value={node.kind} onChange={e => editNode({ kind: e.target.value as BuildingNode['kind'] })}>
                {kinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
              <label>Landmark floor<select aria-label="Landmark floor" value={node.floor} onChange={e => editNode({ floor: Number(e.target.value) })}>
                {doc.floors.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              <NumberField label="X (m)" value={node.x} update={value => editNode({ x: value ?? 0 })} />
              <NumberField label="Y on plan (m)" value={node.z} update={value => editNode({ z: value ?? 0 })} />
              <NumberField label="Elevation above floor (m)" value={node.elevation ?? 0} update={value => editNode({ elevation: value ?? 0 })} min={0} />
              <Quality label="Landmark measurement status" value={node.measurement} update={measurement => editNode({ measurement })} />
              <NumberField label="Turning clearance (m)" value={node.turn_clearance} update={turn_clearance => editNode({ turn_clearance })} min={.01} />
              {node.kind === 'rest' && <>
                <label className="scanner-check"><input type="checkbox" checked={node.seat_back ?? false} onChange={e => editNode({ seat_back: e.target.checked })} /> Backrest</label>
                <label className="scanner-check"><input type="checkbox" checked={node.seat_arms ?? false} onChange={e => editNode({ seat_arms: e.target.checked })} /> Armrests</label>
                <NumberField label="Space beside seat (m)" value={node.aid_space} min={.01} update={aid_space => editNode({ aid_space })} />
              </>}
              <button className="resilience-button" onClick={() => {
                const removed = new Set(doc.connections.filter(item => item.source === nodeId || item.target === nodeId).map(item => item.id))
                removed.add('rest_' + nodeId)
                setDoc({ ...doc, nodes: doc.nodes.filter(item => item.id !== nodeId), connections: doc.connections.filter(item => !removed.has(item.id)),
                  evidence: doc.evidence?.filter(item => !removed.has(item.feature_id)) })
                setNodeId('')
                if (removed.has(edgeId)) setEdgeId('')
              }}>Remove landmark and its links</button>
            </>}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Connections</legend>
          <form className="editor-fields" onSubmit={connect}>
            <label>From<select aria-label="Connection from" value={from} onChange={e => setFrom(e.target.value)}><option value="">Choose</option>{choices}</select></label>
            <label>To<select aria-label="Connection to" value={to} onChange={e => setTo(e.target.value)}><option value="">Choose</option>{choices}</select></label>
            <button className="resilience-button" disabled={!from || !to || from === to}>Add connection</button>
          </form>
          <div className="editor-fields">
            <label>Selected connection<select aria-label="Selected connection" value={edgeId} onChange={e => setEdgeId(e.target.value)}><option value="">Choose</option>
              {doc.connections.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            {edge && <>
              <label>Connection name<input aria-label="Connection name" value={edge.label} onChange={e => editEdge({ label: e.target.value })} /></label>
              <label>Connection type<select aria-label="Connection type" value={edge.kind} onChange={e => editEdge({ kind: e.target.value as Connection['kind'] })}>
                {paths.map(kind => <option key={kind}>{kind}</option>)}</select></label>
              <label className="scanner-check"><input type="checkbox" checked={edge.available} onChange={e => editEdge({ available: e.target.checked })} /> Normally open</label>
              <Quality label="Connection measurement status" value={edge.measurement} update={measurement => editEdge({ measurement })} />
              <NumberField label="Clear width (m)" value={edge.width} min={.01} update={width => editEdge({ width })} />
              <NumberField label="Threshold (m)" value={edge.threshold} min={0} update={threshold => editEdge({ threshold })} />
              <label>Surface<select aria-label="Surface" value={edge.surface ?? ''} onChange={e => editEdge({ surface: e.target.value as Connection['surface'] || null })}>
                <option value="">Unknown</option>{['tile', 'rubber', 'metal'].map(item => <option key={item}>{item}</option>)}</select></label>
              {(edge.kind === 'door' || edge.kind === 'elevator') && <label>Door operation<select aria-label="Door operation" value={edge.door_type ?? ''}
                onChange={e => editEdge({ door_type: e.target.value as Connection['door_type'] || null })}><option value="">Unknown</option>
                {['open', 'automatic', 'manual'].map(item => <option key={item}>{item}</option>)}</select></label>}
              {edge.kind === 'elevator' && <>
                <NumberField label="Cabin width (m)" value={edge.cabin_width} min={.01} update={cabin_width => editEdge({ cabin_width })} />
                <NumberField label="Cabin depth (m)" value={edge.cabin_depth} min={.01} update={cabin_depth => editEdge({ cabin_depth })} />
              </>}
              {edge.kind === 'stairs' && <NumberField label="Number of steps" value={edge.steps} min={1} increment={1} update={steps => editEdge({ steps })} />}
              <button className="resilience-button" onClick={() => {
                setDoc({ ...doc, connections: doc.connections.filter(item => item.id !== edgeId), evidence: doc.evidence?.filter(item => item.feature_id !== edgeId) })
                setEdgeId('')
              }}>Remove connection</button>
            </>}
          </div>
        </fieldset>
      </div>
    </div>
    <p className="editor-instruction">Mark dimensions as measured only when you have a direct measurement. Estimated and unknown values can explain a route exclusion. Calibrating a plan sets scale only.</p>
    {message && <p role="status">{message}</p>}
    {saveError && <p className="building-validation" role="alert"><strong>Building could not be saved.</strong> {saveError}</p>}
    <div className="checkpoint-actions editor-save">
      <button className="checkpoint-primary" disabled={busy} onClick={() => void save(false)}>{busy ? 'Working…' : 'Save and open building'}</button>
      {editable && <button className="resilience-button" disabled={busy} onClick={() => void save(true)}>Save as new building</button>}
      <button className="resilience-button" disabled={busy} onClick={() => exportBuilding(doc)}>Export draft JSON</button>
    </div>
  </section>
}
