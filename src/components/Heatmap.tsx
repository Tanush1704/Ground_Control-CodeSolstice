import { useLayoutEffect, useMemo, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { InstancedMesh, Object3D } from 'three'
import type { HeatmapResult, HeatStatus } from '../simulation/api'
import { palette as brand } from '../palette'
import { mall, nodes, positionOf, showsFloor, type Position, type SceneFloor } from '../simulation/mall'

const palette = {
  reachable: { color: brand.lime, label: 'Reachable' },
  limited: { color: brand.lavender, label: 'Limited' },
  unreachable: { color: brand.coral, label: 'Unreachable' },
  unknown: { color: brand.unknown, label: 'Unverified' },
} satisfies Record<HeatStatus, { color: string; label: string }>

const statuses = Object.keys(palette) as HeatStatus[]
type Marker = { at: Position; scale: Position; angle: number }

function HeatBatch({ items, status, points }: { items: Marker[]; status: HeatStatus; points?: boolean }) {
  const ref = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current!
    const shape = new Object3D()
    items.forEach(({ at, scale, angle }, i) => {
      shape.position.set(...at)
      shape.scale.set(...scale)
      shape.rotation.y = angle
      shape.updateMatrix()
      mesh.setMatrixAt(i, shape.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items])
  return <instancedMesh ref={ref} args={[undefined, undefined, items.length]} renderOrder={1}>
    {points ? <cylinderGeometry args={[.5, .5, 1, status === 'reachable' || status === 'unknown' ? 16 : 4]} /> : <boxGeometry args={[1, 1, 1]} />}
    <meshBasicMaterial color={palette[status].color} transparent opacity={points ? .9 : .64} depthWrite={false} toneMapped={false} />
  </instancedMesh>
}

export function HeatmapOverlay({ data, floor }: { data: HeatmapResult | null; floor: SceneFloor }) {
  const batches = useMemo(() => {
    const pointGroups: Record<HeatStatus, Marker[]> = { reachable: [], limited: [], unreachable: [], unknown: [] }
    const linkGroups: Record<HeatStatus, Marker[]> = { reachable: [], limited: [], unreachable: [], unknown: [] }
    const links = data?.links ?? mall.edges.map(edge => ({ from: edge.from, to: edge.to, status: 'unknown' as const }))
    for (const link of links) {
      const a = nodes[link.from], b = nodes[link.to]
      if (a.floor !== b.floor || !showsFloor(floor, a.floor)) continue
      const [x, y, z] = positionOf(link.from, floor, .078)
      const [u, , v] = positionOf(link.to, floor)
      const length = Math.hypot(u - x, v - z)
      const dashed = link.status === 'limited' || link.status === 'unreachable'
      const count = dashed ? Math.max(1, Math.ceil(length / .85)) : 1
      const segment = length / count
      for (let index = 0; index < count; index++) {
        const fraction = (index + .5) / count
        linkGroups[link.status].push({
          at: [x + (u - x) * fraction, y, z + (v - z) * fraction],
          scale: [.76, .012, dashed ? segment * .71 : length],
          angle: Math.atan2(u - x, v - z),
        })
      }
    }
    for (const point of mall.nodes) {
      if (!showsFloor(floor, point.floor)) continue
      const size = point.destination ? .84 : .44
      pointGroups[data?.nodes[point.id] ?? 'unknown'].push({
        at: positionOf(point.id, floor, .099), scale: [size, .012, size], angle: (data?.nodes[point.id] === 'unreachable' ? Math.PI / 4 : 0),
      })
    }
    return { pointGroups, linkGroups }
  }, [data, floor])

  return <>{statuses.map(status => <group key={status}>
    {batches.linkGroups[status].length > 0 && <HeatBatch items={batches.linkGroups[status]} status={status} />}
    {batches.pointGroups[status].length > 0 && <HeatBatch items={batches.pointGroups[status]} status={status} points />}
  </group>)}</>
}

export function HeatmapLegend({ data, loading, error, retry }: { data: HeatmapResult | null; loading: boolean; error: boolean; retry: () => void }) {
  const criteria = data?.criteria
  const total = mall.nodes.length
  const counts = Object.values(data?.nodes ?? {}).reduce<Record<HeatStatus, number>>((acc, status) => {
    acc[status] += 1
    return acc
  }, { reachable: 0, limited: 0, unreachable: 0, unknown: data ? 0 : total })
  return (
    <div className="heatmap-legend" aria-label="Accessibility heatmap legend" aria-busy={loading}>
      <div className="heatmap-keys">
        {statuses.map(status => <span key={status} data-status={status}>
          <i aria-hidden="true" />{palette[status].label}<b>{counts[status]}</b>
        </span>)}
      </div>
      {loading && <small role="status">Evaluating navigation points…</small>}
      {error && <small role="status">Heatmap unavailable. <button onClick={retry}>Retry heatmap</button></small>}
      <details>
        <summary>Classification criteria <ChevronDown size={12} /></summary>
        <p>Counts show navigation points. Chartreuse marks reachable points. Dashed lavender marks a route{criteria ? ` at least ${criteria.detour_metres} m and ${criteria.detour_percent}% longer` : ' with a significant detour'} or a point that depends on an elevator, ramp{data?.endurance_active ? ', or rest area' : ''}.</p>
        {data?.endurance_active && <p>Reachability includes the walking limit and available seating that meets this profile’s rest requirements.</p>}
        {data?.evidence_active && <p>Grey links can depend on stale, unknown, or conflicting simulated observations.</p>}
        <p>Coral marks unreachable points and blocked or unsuitable links. Grey marks pending or unverified measurements.</p>
      </details>
    </div>
  )
}
