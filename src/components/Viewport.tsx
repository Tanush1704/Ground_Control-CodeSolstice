import { useEffect, useState } from 'react'
import { Armchair, Box, ChevronDown, CircleAlert, CircleCheck, Crosshair, Flag, Layers3, Loader, Minus, Pause, Play, Plus, Route, Scan, View, Video, Waypoints } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { getHeatmap, type Metrics } from '../simulation/api'
import type { CameraMode, Floor } from '../simulation/mall'
import { nextCheckpoint } from '../simulation/checkpoints'
import { isMall, mall, positionOf } from '../simulation/mall'
import { palette } from '../palette'
import { currentRest } from '../simulation/motion'
import { useSimulator } from '../simulation/store'
import { useScenarioData } from '../simulation/useScenarioData'
import { CheckpointControls } from './CheckpointControls'
import { EvidenceMarkers } from './EvidenceMarkers'
import { HeatmapLegend, HeatmapOverlay } from './Heatmap'
import { NavigationGuide } from './NavigationGuide'
import { RouteLayers } from './RouteLayers'
import { Scene, type CameraView, type ViewCommand } from './Scene'

function CheckpointMarker() {
  const node = useSimulator(state => state.status === 'blocked' || state.loading ? null : nextCheckpoint(state.motion)?.node)
  if (!node) return null
  const position = positionOf(node, 'building', .045)
  return <group position={position} rotation-x={-Math.PI / 2}>
    <mesh><ringGeometry args={[.57, .69, 24]} /><meshBasicMaterial color={palette.ink} /></mesh>
    <mesh><ringGeometry args={[.59, .665, 24]} /><meshBasicMaterial color={palette.lavender} /></mesh>
  </group>
}

export default function Viewport({ personal = false, navigation, metrics, demoRevision, cameraMode, setCameraMode, heatmap, setHeatmap }: { personal?: boolean; navigation: boolean; metrics?: Metrics; demoRevision: number; cameraMode: CameraMode; setCameraMode: (mode: CameraMode) => void; heatmap: boolean; setHeatmap: (value: boolean) => void }) {
  const [showRoutes, setShowRoutes] = useState(true)
  const heat = useScenarioData(heatmap, getHeatmap)
  const [sceneReady, setSceneReady] = useState(false)
  const [floor, setFloor] = useState<Floor>('all')
  const [view, setView] = useState<CameraView>('iso')
  const [command, setCommand] = useState<ViewCommand>({ action: 'reset', sequence: 0 })
  const { status, proposed, loading, resting, seating, disrupted, replacement, preview, uncertain } = useSimulator(useShallow(state => ({
    disrupted: Boolean(state.disruption), replacement: state.disruption?.status === 'rerouted', preview: Boolean(state.preview), uncertain: Boolean(state.routes?.uncertain_alternative), status: state.status, resting: Boolean(currentRest(state.motion)),
    seating: state.mobility.endurance.max_distance !== null || state.mobility.preferences.prefer_seating, proposed: Boolean(state.changes.proposed_ramp), loading: state.loading,
  })))
  const camera = (action: ViewCommand['action']) => setCommand(previous => ({ action, sequence: previous.sequence + 1 }))
  useEffect(() => {
    setShowRoutes(true)
    setFloor('all')
    setView('iso')
    setCommand(previous => ({ action: 'reset', sequence: previous.sequence + 1 }))
  }, [demoRevision])
  const actualMode = navigation && sceneReady ? cameraMode : 'overview'
  const overview = actualMode === 'overview'
  const sceneFloor = overview ? floor : 'building'
  const toggleView = () => setView(view === 'iso' ? 'top' : 'iso')
  const StatusIcon = loading ? Loader : { running: resting ? Armchair : Play, paused: Pause, ready: CircleCheck, arrived: Flag, blocked: CircleAlert }[status]
  const liveText = loading ? 'Updating route' : { running: resting ? 'Rest in progress' : 'Simulation running', paused: 'Simulation paused', ready: 'Ready to simulate', arrived: 'Visitor arrived', blocked: 'Route unavailable' }[status]
  return (
    <>
    {personal && navigation && <CheckpointControls id="journey-location" />}
    <section tabIndex={-1} id="journey-map" className={'stage' + (overview ? '' : ' immersive')} aria-label={isMall ? 'Mall viewport' : 'Building viewport'}>
      <div className="scene-surface">
        <Scene floor={sceneFloor} mode={actualMode} view={view} command={command} proposed={proposed} onReady={setSceneReady}>
          {heatmap && <HeatmapOverlay data={heat.result} floor={sceneFloor} />}
          {overview && !personal && <EvidenceMarkers floor={sceneFloor} />}
          {!overview && <CheckpointMarker />}
          <RouteLayers personal={personal} floor={sceneFloor} navigation={navigation} metrics={metrics} first={actualMode === 'first'} showLabels={overview} showRoutes={showRoutes} />
        </Scene>
      </div>
      <div className="camera-fade" key={actualMode} />
      <div className="scene-header">
        {navigation && <label><Video size={15} /><select aria-label="Camera view" disabled={!sceneReady} value={actualMode} onChange={event => setCameraMode(event.target.value as CameraMode)}>
          <option value="overview">Overview</option><option value="follow">Third person</option><option value="first">First person</option>
        </select><ChevronDown size={14} /></label>}
        {overview && <><label><Layers3 size={15} /><select aria-label="Select floor" value={floor} onChange={event => setFloor(event.target.value === 'all' ? 'all' : Number(event.target.value) as Floor)}>
          <option value="all">All floors</option>{mall.floors.map(level => <option key={level.id} value={level.id}>{level.label}</option>)}
        </select><ChevronDown size={14} /></label>
        <button title="Toggle 3D and overhead views" onClick={toggleView}>{view === 'iso' ? <Box size={15} /> : <View size={15} />}{view === 'iso' ? '3D view' : 'Overhead'}</button></>}
      </div>
      {!personal && <div className="map-layer-tools" aria-label="Map layers">
        {navigation && <button aria-pressed={showRoutes} onClick={() => setShowRoutes(!showRoutes)}><Route size={14} />Routes</button>}
        <button aria-pressed={heatmap} onClick={() => setHeatmap(!heatmap)}><Waypoints size={14} />Heatmap</button>
      </div>}
      {heatmap && <HeatmapLegend data={heat.result} loading={heat.loading} error={heat.error} retry={heat.retry} />}
      {navigation && <div className={'viewport-status ' + status} role="status"><StatusIcon size={14} />{liveText}</div>}
      {!overview && <NavigationGuide first={actualMode === 'first'} />}
      {overview && <><div className="map-legend" aria-label="Map legend">
        {navigation && showRoutes && <>
          <span><i className="legend-line accessible" />{replacement ? 'Replacement route' : 'Accessible route'}</span>
          {!personal && <span><i className="legend-line conventional" />Conventional</span>}
          {!personal && uncertain && <span><i className="legend-line uncertain-route" />Uncertain alternative</span>}
          {disrupted && <><span><i className="legend-line before-disruption" />Original route</span><span><i className="legend-line affected-segment" />Affected segment</span></>}
        </>}
        {!navigation && <span><i className="legend-line critical" />Critical link</span>}
        {preview && <span><i className="legend-line conventional" />Fallback preview</span>}
        {seating && <span><Armchair className="rest-legend-icon" size={13} />Rest area</span>}
        <span><CircleAlert size={13} />Blocked</span>
      </div>
      <div className="camera-tools">
        <button aria-label="Zoom in" title="Zoom in" onClick={() => camera('in')}><Plus size={18} /></button>
        <button aria-label="Zoom out" title="Zoom out" onClick={() => camera('out')}><Minus size={18} /></button>
        <button aria-label="Reset camera" title="Reset camera" onClick={() => camera('reset')}><Crosshair size={17} /></button>
        <button aria-label={view === 'iso' ? 'Switch to overhead view' : 'Switch to 3D view'} title={view === 'iso' ? 'Overhead view' : '3D view'} onClick={toggleView}><Scan size={17} /></button>
      </div></>}
    </section>
    {personal && navigation && overview && <div className="map-text-guide" aria-label="Text navigation guidance"><NavigationGuide first={false} overview /></div>}
    {!personal && navigation && <CheckpointControls />}
    </>
  )
}
