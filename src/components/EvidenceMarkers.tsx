import { useShallow } from 'zustand/react/shallow'
import { communityEvidenceLabel } from '../simulation/community'
import { evidenceLabels } from '../simulation/evidence'
import { featureById, mall, nodes, positionOf, showsFloor, type Position, type SceneFloor } from '../simulation/mall'
import { useSimulator } from '../simulation/store'
import { EvidenceBadge } from './EvidencePanel'
import { MapLabel } from './MapLabel'

function markerPosition(id: string, floor: SceneFloor): Position | null {
  const area = mall.restAreas.find(area => area.feature === id)
  if (area) return showsFloor(floor, nodes[area.node].floor) ? positionOf(area.node, floor, .98) : null
  const links = mall.edges.filter(edge => ('feature' in edge && edge.feature === id) || ('gate' in edge && edge.gate === id))
  const link = links.find(edge => showsFloor(floor, nodes[edge.from].floor) || showsFloor(floor, nodes[edge.to].floor))
  if (!link) return null
  const [a, b] = [nodes[link.from], nodes[link.to]]
  if (a.floor !== b.floor) {
    const active = floor === b.floor ? b : a
    const [x, y, z] = positionOf(active.id, floor, 1.25)
    return [x + .85, y, z + .85]
  }
  const [x, y, z] = positionOf(a.id, floor, 1.02)
  const [endX, , endZ] = positionOf(b.id, floor)
  return [(x + endX) / 2, y, (z + endZ) / 2]
}

export function EvidenceMarkers({ floor }: { floor: SceneFloor }) {
  const { snapshot, selected, select, shared, reports, selectedCommunity, selectCommunity } = useSimulator(useShallow(state => ({
    snapshot: state.evidenceSnapshot, selected: state.selectedEvidence, select: state.selectEvidence,
    shared: state.communitySnapshot, reports: state.communityReports,
    selectedCommunity: state.selectedCommunity, selectCommunity: state.selectCommunity,
  })))
  const visible = Object.entries(snapshot?.features ?? {})
    .map(([id, detail]) => ({ id, state: detail.state, position: markerPosition(id, floor) }))
    .filter(item => item.position)
    .sort((a, b) => Number(b.id === selected) - Number(a.id === selected))
    .slice(0, 6)
  const community = new Map<string, typeof reports[number]>()
  for (const report of reports) {
    if (featureById[report.feature_id] && nodes[report.landmark_id] && showsFloor(floor, nodes[report.landmark_id].floor) && !community.has(report.feature_id)) {
      community.set(report.feature_id, report)
    }
  }
  const recent = [...community.values()].sort((a, b) => Number(b.feature_id === selectedCommunity) - Number(a.feature_id === selectedCommunity)).slice(0, 4)
  return <>{visible.map(({ id, state, position }) => <MapLabel key={id} position={position!} layer={32} interactive>
    <button className="map-evidence-marker" title={featureById[id].label}
      aria-label={featureById[id].label + ' evidence · ' + evidenceLabels[state]} onClick={() => {
        select(id)
        document.getElementById('environmental-evidence')?.scrollIntoView({ block: 'nearest' })
      }}><EvidenceBadge state={state} /></button>
  </MapLabel>)}
    {recent.map(report => {
      const state = shared?.features[report.feature_id]?.state ?? 'unknown'
      const [x, y, z] = positionOf(report.landmark_id, floor, 1.55)
      const label = featureById[report.feature_id].label
      return <MapLabel key={'community-' + report.feature_id} position={[x + .55, y, z]} layer={33} interactive>
        <button className="map-evidence-marker community-marker" title={label}
          aria-label={label + ' community report · ' + (communityEvidenceLabel(state) ?? evidenceLabels[state])}
          onClick={() => {
            selectCommunity(report.feature_id)
            const heading = document.getElementById('community-title')
            heading?.focus({ preventScroll: true })
            heading?.scrollIntoView({ block: 'nearest' })
          }}>Community <EvidenceBadge state={state} community /></button>
      </MapLabel>
    })}
  </>
}
