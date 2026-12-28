import { useEffect, useState } from 'react'
import { Box, ChevronDown, Crosshair, Layers3, Minus, Plus, Scan, View } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { Metrics } from '../simulation/api'
import type { Floor } from '../simulation/mall'
import { useSimulator } from '../simulation/store'
import { RouteLayers } from './RouteLayers'
import { Scene, type CameraView, type ViewCommand } from './Scene'

export default function Viewport({ navigation, metrics, demoRevision }: { navigation: boolean; metrics?: Metrics; demoRevision: number }) {
  const [floor, setFloor] = useState<Floor>('all')
  const [view, setView] = useState<CameraView>('iso')
  const [command, setCommand] = useState<ViewCommand>({ action: 'reset', sequence: 0 })
  const { status, proposed, loading } = useSimulator(useShallow(state => ({
    status: state.status, proposed: Boolean(state.changes.proposed_ramp), loading: state.loading,
  })))
  const camera = (action: ViewCommand['action']) => setCommand(previous => ({ action, sequence: previous.sequence + 1 }))
  useEffect(() => {
    setFloor('all')
    setView('iso')
    setCommand(previous => ({ action: 'reset', sequence: previous.sequence + 1 }))
  }, [demoRevision])
  const toggleView = () => setView(view === 'iso' ? 'top' : 'iso')
  const liveText = loading ? 'Updating route' : { running: 'Simulation running', paused: 'Simulation paused', ready: 'Ready to simulate', arrived: 'Visitor arrived', blocked: 'Route unavailable' }[status]
  return (
    <section className="stage" aria-label="Mall viewport">
      <div className="scene-surface">
        <Scene floor={floor} view={view} command={command} proposed={proposed}>
          <RouteLayers floor={floor} navigation={navigation} metrics={metrics} />
        </Scene>
      </div>
      <div className="scene-header">
        <label><Layers3 size={15} /><select aria-label="Select floor" value={floor} onChange={event => setFloor(event.target.value === 'all' ? 'all' : Number(event.target.value) as Floor)}>
          <option value="all">All floors</option><option value="0">Ground floor</option><option value="1">First floor</option>
        </select><ChevronDown size={14} /></label>
        <button title="Toggle 3D and overhead views" onClick={toggleView}>{view === 'iso' ? <Box size={15} /> : <View size={15} />}{view === 'iso' ? '3D view' : 'Overhead'}</button>
      </div>
      {navigation && <div className={'viewport-status ' + status} role="status"><span />{liveText}</div>}
      <div className="map-legend" aria-label="Map legend">
        {navigation && <>
          <span><i className="legend-line green" />Accessible</span>
          <span><i className="legend-line blue" />Conventional</span>
        </>}
        {!navigation && <span><i className="legend-line amber" />Critical link</span>}
        <span><i className="legend-line red" />Blocked</span>
      </div>
      <div className="camera-tools">
        <button aria-label="Zoom in" title="Zoom in" onClick={() => camera('in')}><Plus size={18} /></button>
        <button aria-label="Zoom out" title="Zoom out" onClick={() => camera('out')}><Minus size={18} /></button>
        <button aria-label="Reset camera" title="Reset camera" onClick={() => camera('reset')}><Crosshair size={17} /></button>
        <button aria-label={view === 'iso' ? 'Switch to overhead view' : 'Switch to 3D view'} title={view === 'iso' ? 'Overhead view' : '3D view'} onClick={toggleView}><Scan size={17} /></button>
      </div>
    </section>
  )
}
