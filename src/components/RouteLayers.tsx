import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import { Accessibility, Armchair, ArrowDownUp, CircleAlert, DoorOpen, Flag, Footprints, MapPin, PersonStanding, TriangleAlert } from 'lucide-react'
import { Group, Vector3 } from 'three'
import { palette } from '../palette'
import { useShallow } from 'zustand/react/shallow'
import { MapLabel } from './MapLabel'
import type { Metrics } from '../simulation/api'
import { defaultFeatures, featureById, features, isMall, mall, nodes, positionOf, showsFloor, type SceneFloor, type Position, type Route } from '../simulation/mall'
import { currentRest, legVector, motionFloor, motionPosition } from '../simulation/motion'
import { profileById } from '../simulation/mobility'
import { edgeFixtures, type Disruption } from '../simulation/resilience'
import { useSimulator } from '../simulation/store'

const profileIcons = { pedestrian: Footprints, elderly: PersonStanding, crutches: PersonStanding, scooter: Accessibility, wheelchair: Accessibility }

function Dot({ position, color }: { position: Position; color: string }) {
  return (
    <group position={position} rotation-x={-Math.PI / 2}>
      <mesh><circleGeometry args={[.39, 28]} /><meshBasicMaterial color={palette.ink} /></mesh>
      <mesh position-z={.004}><circleGeometry args={[.27, 24]} /><meshBasicMaterial color={color} /></mesh>
    </group>
  )
}

function Path({ route, floor, accessible, variant }: { route: Pick<Route, 'nodes'>; floor: SceneFloor; accessible: boolean; variant?: 'original' | 'preview' | 'uncertain' }) {
  const parts: Position[][] = []
  let part: Position[] = []
  route.nodes.forEach((id, index) => {
    if (!showsFloor(floor, nodes[id].floor)) {
      if (part.length) parts.push(part)
      part = []
      return
    }
    const [x, y, z] = positionOf(id, floor, accessible ? .19 : .22)
    const before = nodes[route.nodes[Math.max(index - 1, 0)]]
    const after = nodes[route.nodes[Math.min(index + 1, route.nodes.length - 1)]]
    const dx = after.x - before.x
    const dz = after.z - before.z
    const scale = accessible ? 0 : .29 / (Math.hypot(dx, dz) || 1)
    part.push([x - dz * scale, y, z + dx * scale])
  })
  if (part.length) parts.push(part)
  const outer = variant === 'original' || variant === 'uncertain' ? palette.warningInk : accessible ? palette.ink : palette.violetInk
  const inner = variant === 'original' ? palette.coral : variant === 'uncertain' ? palette.lavender : accessible ? palette.lime : palette.lavender
  return parts.filter(segment => segment.length > 1).map((segment, index) => (
    <group key={index}>
      <Line points={segment} color={outer} lineWidth={accessible ? 8 : 6.6}
        dashed={!accessible} dashSize={.48} gapSize={.26} depthWrite={false} renderOrder={2} toneMapped={false} />
      <Line points={segment} color={inner} lineWidth={accessible ? 4.7 : 3.4}
        dashed={!accessible} dashSize={.48} gapSize={.26} depthWrite={false} renderOrder={3} toneMapped={false} />
    </group>
  ))
}

function RecoveryPrefix({ prefix, floor }: { prefix: NonNullable<import('../simulation/mall').RoutePair['recovery_prefix']>; floor: SceneFloor }) {
  const { edge, from, to } = prefix
  if (!showsFloor(floor, nodes[edge.from].floor) || !showsFloor(floor, nodes[edge.to].floor)) return null
  const a = positionOf(edge.from, floor, .19), b = positionOf(edge.to, floor, .19)
  const at = (part: number): Position => [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, a[2] + (b[2] - a[2]) * part]
  return <Line points={[at(from), at(to)]} color={palette.lime} lineWidth={4.7} depthWrite={false} renderOrder={3} toneMapped={false} />
}

function Anchors({ floor }: { floor: SceneFloor }) {
  const { start, end } = useSimulator(useShallow(state => ({ start: state.start, end: state.end })))
  return (
    <>
      {[start, end].map((id, index) => {
        if (id === start && index === 1) return null
        const node = nodes[id]
        if (!showsFloor(floor, node.floor)) return null
        const Icon = !index ? MapPin : node.kind === 'exit' ? DoorOpen : Flag
        const [x, y, z] = positionOf(id, floor, .24)
        return (
          <group key={index}>
            <Dot position={[x, y, z]} color={index ? palette.lavender : palette.lime} />
            <MapLabel position={[x, y + (index ? .58 : .7), z + (index ? 0 : .65)]} layer={27}>
              <span className={'map-tag ' + (index ? 'destination-tag' : 'origin-tag')}><Icon size={13} strokeWidth={2.3} />{node.label}</span>
            </MapLabel>
          </group>
        )
      })}
    </>
  )
}

function LiftTags({ floor }: { floor: SceneFloor }) {
  const changes = useSimulator(state => state.changes)
  const shown = floor === 0 ? 'ground' : 'upper'
  return (['west', 'east'] as const).map(side => {
    if (changes[side + '_lift'] === false) return null
    const [x, y, z] = positionOf(side + '_' + shown, floor, 1.55)
    return (
      <MapLabel key={side} position={[x - .1, y, z + .8]} layer={17}>
        <span className="map-tag lift-tag"><ArrowDownUp size={12} />{side === 'west' ? 'West elevator' : 'East elevator'}</span>
      </MapLabel>
    )
  })
}

function RestTags({ floor }: { floor: SceneFloor }) {
  const { changes, itinerary, restIndex, exclusions, evidence, showSeats } = useSimulator(useShallow(state => ({
    changes: state.changes, itinerary: state.routes?.accessible?.rests, restIndex: state.motion.restIndex ?? 0,
    exclusions: state.routes?.exclusions, evidence: state.activeEvidenceSnapshot,
    showSeats: state.mobility.endurance.max_distance !== null || state.mobility.preferences.prefer_seating,
  })))
  if (!showSeats) return null

  return <>{mall.restAreas.map(site => {
    if (!showsFloor(floor, nodes[site.node].floor)) return null
    const feature = featureById[site.feature]
    const available = changes[site.feature] ?? feature.available
    const stop = itinerary?.some((rest, index) => index >= restIndex && rest.feature === site.feature)
    const [x, y, z] = positionOf(site.node, floor, .11)
    const report = evidence?.features[site.feature]?.state
    const unknown = 'measurement' in site && site.measurement !== 'measured'
      || report === 'unknown' || report === 'stale' || report === 'conflicting'
    const unsuitable = available && exclusions?.some(item => item.code === 'rest_unsuitable' && item.feature_id === site.feature)
    const proposed = !available && !feature.available
    const blocked = !available && !proposed || report === 'unavailable' || unsuitable && !unknown
    const label = feature.label + (proposed ? ' · Proposed' : unknown ? ' · Uncertain seating' : blocked ? ' · Rest unavailable'
      : stop ? ' · Planned rest' : ' · Known seating')
    const color = proposed || unknown ? palette.unknown : blocked ? palette.coral : stop ? palette.lime : palette.lavender
    return <group key={site.feature}>
      <Dot position={[x, y, z]} color={color} />
      <MapLabel position={[x, y + .79, z]} layer={24}>
        <span className={'map-tag seat-tag' + (stop ? ' planned' : '') + (blocked ? ' offline' : '')}>
          <Armchair size={14} />{label}
        </span>
      </MapLabel>
    </group>
  })}</>
}

export function Barriers({ floor }: { floor: SceneFloor }) {
  const changes = useSimulator(state => state.changes)
  return mall.edges.map(edge => {
    const featureId = [('gate' in edge ? edge.gate : undefined), ('feature' in edge ? edge.feature : undefined)]
      .find(id => id && id !== 'proposed_ramp' && !(changes[id] ?? defaultFeatures[id]))
    if (!featureId) return null
    const a = nodes[edge.from], b = nodes[edge.to]
    if (!showsFloor(floor, a.floor) && !showsFloor(floor, b.floor)) return null
    const from = positionOf(edge.from, floor, .18), to = positionOf(edge.to, floor, .18)
    const vertical = a.floor !== b.floor
    const anchor = vertical ? (floor === 0 ? from : to) : from.map((value, i) => (value + to[i]) / 2) as Position
    if ('gate' in edge && edge.gate === featureId) {
      const door = mall.rooms.find(room => room.id + '_door' === featureId)
      if (door) {
        anchor[0] = door.door
        anchor[2] = door.z + (door.entry === 'north' ? -1 : 1) * door.depth / 2
      } else if (featureId === 'main_entry') anchor[2] = 9.65
      else anchor[0] = 15.49
    }
    const label = features.find(feature => feature.id === featureId)!.label
    const radians = Math.atan2(b.x - a.x, b.z - a.z)
    const stops = vertical ? [] : [anchor]
    return (
      <group key={edge.from + edge.to}>
        {stops.map((point, index) => (
          <group position={point} key={index} rotation-y={radians}>
            <mesh rotation-x={-Math.PI / 2}><ringGeometry args={[.58, .71, 32]} /><meshBasicMaterial color={palette.coral} /></mesh>
            <mesh position-y={.34}><boxGeometry args={[1.05, .22, .13]} /><meshStandardMaterial color={palette.coral} /></mesh>
            {[-.32, 0, .32].map(x => <mesh key={x} position={[x, .34, .073]} rotation-z={-.7}>
              <boxGeometry args={[.061, .206, .014]} /><meshBasicMaterial color={palette.warningInk} toneMapped={false} />
            </mesh>)}
            <mesh position={[-.38, .15, 0]}><boxGeometry args={[.08, .3, .16]} /><meshStandardMaterial color={palette.warningInk} /></mesh>
            <mesh position={[.38, .15, 0]}><boxGeometry args={[.08, .3, .16]} /><meshStandardMaterial color={palette.warningInk} /></mesh>
          </group>
        ))}
        {(typeof floor !== 'number' || !vertical) && <Line points={[from, to]} color={palette.coral} dashed dashSize={.33} gapSize={.23} lineWidth={2.9} toneMapped={false} />}
        <MapLabel position={[anchor[0], anchor[1] + 1.08, anchor[2]]} layer={29}>
          <span className="map-tag barrier-tag"><CircleAlert size={12} />{label} closed</span>
        </MapLabel>
      </group>
    )
  })
}

function Visitor({ floor, show, marker }: { floor: SceneFloor; show: boolean; marker: boolean }) {
  const group = useRef<Group>(null)
  const heading = useRef<Group>(null)
  const left = useRef<Group>(null)
  const right = useRef<Group>(null)
  const wheel = useRef<Group>(null)
  const prior = useRef(new Vector3())
  const hasPosition = useRef(false)
  const invalidate = useThree(state => state.invalidate)
  const profile = useSimulator(state => state.profile)
  const start = useSimulator(state => state.start)
  const { avatar } = profileById[profile]
  const wheelchair = avatar === 'wheelchair' || avatar === 'scooter'
  const Icon = profileIcons[avatar]
  const equipment = useSimulator(state => state.mobility.hard)
  const xScale = wheelchair ? equipment.width / .7 : 1
  const zScale = wheelchair ? equipment.length : 1

  useEffect(() => useSimulator.subscribe((state, previous) => {
    if (state.status !== previous.status || state.motion !== previous.motion || state.loading !== previous.loading) invalidate()
  }), [invalidate])

  useFrame(({ clock }, delta) => {
    const body = group.current!, facing = heading.current!
    const simulation = useSimulator.getState()
    simulation.tick(delta)
    const motion = useSimulator.getState().motion
    const leg = motion.legs[motion.index]
    const playing = simulation.status === 'running' && !simulation.loading
    const moving = playing && !currentRest(motion)
    if (leg) {
      const vector = legVector(leg)
      if (Math.hypot(vector.x, vector.z) > .01) facing.rotation.y = Math.atan2(vector.x, vector.z)
    }
    body.position.set(...motionPosition(motion, floor))
    const distance = Math.hypot(body.position.x - prior.current.x, body.position.z - prior.current.z)
    if (wheel.current && hasPosition.current && moving && !leg?.edge.elevator && distance < 1.5) {
      for (const tire of wheel.current.children) tire.rotation.z -= distance / .28
    }
    prior.current.copy(body.position)
    hasPosition.current = true
    body.visible = show && (typeof floor !== 'number' || motionFloor(motion) === floor)
    const stride = moving && leg && !leg.edge.elevator ? Math.sin(clock.elapsedTime * 9 * simulation.speed) * .34 : 0
    if (left.current) left.current.rotation.x = stride
    if (right.current) right.current.rotation.x = -stride
    if (playing) invalidate()
  }, -1)

  return (
    <group ref={group} position={positionOf(start, floor, .12)}>
      <group ref={heading} scale={[xScale, 1, zScale]}>
        <mesh position={[0, wheelchair ? .99 : 1.33, 0]} castShadow><sphereGeometry args={[.15, 12, 10]} /><meshStandardMaterial color="#c78f70" /></mesh>
        <mesh position={[0, wheelchair ? .76 : .94, 0]} castShadow><capsuleGeometry args={[.17, .22, 4, 8]} /><meshStandardMaterial color={profile === 'elderly' ? palette.lavender : palette.ink} /></mesh>
        {wheelchair ? <>
          <mesh position={[0, .51, -.24]} castShadow>
            <boxGeometry args={[.37, .34, .075]} /><meshStandardMaterial color={palette.lavender} />
          </mesh>
          <mesh position={[0, .365, .035]} castShadow>
            <boxGeometry args={[.39, .07, .46]} /><meshStandardMaterial color={palette.ink} />
          </mesh>
          <mesh position={[0, .115, .31]} castShadow>
            <boxGeometry args={[.32, .035, .18]} /><meshStandardMaterial color="#606e69" metalness={.4} />
          </mesh>
          <group ref={wheel}>
            {[-.245, .245].map(x => <group key={x} position={[x, .28, -.10]} rotation-y={Math.PI / 2}>
              <mesh castShadow><torusGeometry args={[.245, .035, 7, 24]} /><meshStandardMaterial color="#292c2a" /></mesh>
              <mesh position-z={Math.sign(x) * .045}><torusGeometry args={[.217, .012, 5, 24]} /><meshStandardMaterial color="#c4d0c8" metalness={.5} roughness={.37} /></mesh>
              <mesh><sphereGeometry args={[.036, 8, 6]} /><meshStandardMaterial color="#637e72" /></mesh>
              {[0, Math.PI / 3, -Math.PI / 3].map(angle => <mesh key={angle} rotation-z={angle}>
                <boxGeometry args={[.016, .445, .016]} /><meshStandardMaterial color="#aebdb4" metalness={.32} />
              </mesh>)}
            </group>)}
          </group>
          {[-.16, .16].map(x => <group key={x} position-x={x}>
            <mesh position={[0, .075, .28]} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[.068, .068, .035, 12]} /><meshStandardMaterial color="#2f3834" />
            </mesh>
            <mesh position={[0, .24, .18]} rotation-x={-.49}>
              <capsuleGeometry args={[.052, .19, 3, 7]} /><meshStandardMaterial color="#3f5350" />
            </mesh>
            <mesh position={[0, .395, .13]} rotation-x={Math.PI / 2}>
              <capsuleGeometry args={[.061, .22, 3, 7]} /><meshStandardMaterial color="#3f5350" />
            </mesh>
            <mesh position={[Math.sign(x) * .031, .66, .07]} rotation-x={.7}>
              <capsuleGeometry args={[.049, .21, 4, 7]} /><meshStandardMaterial color="#c78f70" />
            </mesh>
          </group>)}
          {avatar === 'scooter' && <>
            <mesh position={[0, .15, .25]} castShadow><boxGeometry args={[.42, .11, .55]} /><meshStandardMaterial color={palette.lavender} /></mesh>
            <mesh position={[0, .43, .44]} rotation-x={.15}><cylinderGeometry args={[.027, .033, .58, 8]} /><meshStandardMaterial color={palette.ink} /></mesh>
            <mesh position={[0, .7, .41]} rotation-z={Math.PI / 2}><cylinderGeometry args={[.027, .027, .34, 8]} /><meshStandardMaterial color={palette.ink} /></mesh>
          </>}
          <mesh position={[0, 1.059, -.025]}>
            <sphereGeometry args={[.123, 12, 8, 0, Math.PI * 2, 0, Math.PI * .53]} /><meshStandardMaterial color="#40352e" />
          </mesh>
        </> : <>
          <group ref={left} position={[-.1, .66, 0]}><mesh position-y={-.29} castShadow><capsuleGeometry args={[.069, .45, 3, 7]} /><meshStandardMaterial color="#425650" /></mesh></group>
          <group ref={right} position={[.1, .66, 0]}><mesh position-y={-.29} castShadow><capsuleGeometry args={[.069, .45, 3, 7]} /><meshStandardMaterial color="#425650" /></mesh></group>
          {avatar === 'crutches' && [-.27, .27].map(x => <mesh key={x} position={[x, .52, .18]} rotation-x={-.22}>
            <cylinderGeometry args={[.023, .023, .95, 8]} /><meshStandardMaterial color="#70867a" />
          </mesh>)}
          {profile === 'elderly' && <mesh position={[.26, .33, .25]} rotation-z={-.12}><cylinderGeometry args={[.026, .026, .63, 8]} /><meshStandardMaterial color="#7e6752" /></mesh>}
        </>}
      </group>
      {show && marker && <MapLabel position={[0, 1.54, 0]} layer={26}>
        <VisitorMarker floor={floor} Icon={Icon} />
      </MapLabel>}
    </group>
  )
}

function VisitorMarker({ floor, Icon }: { floor: SceneFloor; Icon: typeof Accessibility }) {
  const current = useSimulator(state => motionFloor(state.motion))
  return typeof floor !== 'number' || current === floor ? <span className="visitor-pin"><Icon size={15} /></span> : null
}

function AnalysisMarkers({ floor, metrics }: { floor: SceneFloor; metrics: Metrics }) {
  const critical = new Set(metrics.impacts.filter(feature => feature.available && feature.lost.length).map(feature => feature.id))
  return <>
    {metrics.inaccessible.filter(id => showsFloor(floor, nodes[id].floor)).map(id => {
      const [x, y, z] = positionOf(id, floor, .22)
      return <group key={id}>
        <Dot position={[x, y, z]} color={palette.coral} />
        <MapLabel position={[x, y + .95, z]} layer={27}>
          <span className="map-tag barrier-tag"><CircleAlert size={12} />{nodes[id].label}</span>
        </MapLabel>
      </group>
    })}
    {mall.edges.map(edge => {
      const feature = 'feature' in edge ? edge.feature : undefined
      if (!feature || !critical.has(feature)) return null
      if (!showsFloor(floor, nodes[edge.from].floor) && !showsFloor(floor, nodes[edge.to].floor)) return null
      const a = positionOf(edge.from, floor, .23)
      const b = positionOf(edge.to, floor, .23)
      const [x, y, z] = floor === 'all' ? b : nodes[edge.from].floor === floor ? a : b
      const label = features.find(item => item.id === feature)?.label
      const displayLabel = mall.edges.find(item => 'feature' in item && item.feature === feature) === edge
      return <group key={edge.from + edge.to}>
        {nodes[edge.from].floor === nodes[edge.to].floor && <Line points={[a, b]} color={palette.coral} lineWidth={4} dashed dashSize={.38} gapSize={.24} toneMapped={false} />}
        {displayLabel && <>
          <Dot position={[x, y, z]} color={palette.coral} />
          <MapLabel position={[x, y + .9, z]} layer={27}>
            <span className="map-tag critical-tag"><TriangleAlert size={12} />{label}</span>
          </MapLabel>
        </>}
      </group>
    })}
  </>
}

function AffectedSegments({ disruption, floor }: { disruption: Disruption; floor: SceneFloor }) {
  const links = disruption.affectedLink ? [disruption.affectedLink] : disruption.original.legs
    .filter(leg => edgeFixtures(leg).some(id => disruption.features.includes(id)))
    .map(leg => [leg.from, leg.to] as const)
  return links.map(([from, to], i) => {
    const aShown = showsFloor(floor, nodes[from].floor), bShown = showsFloor(floor, nodes[to].floor)
    if (!aShown && !bShown) return null
    const a = positionOf(from, floor, .27), b = positionOf(to, floor, .27)
    const point = aShown ? a : b
    return <group key={i}>
      {aShown && bShown && <Line points={[a, b]} dashed dashSize={.22} gapSize={.18} color={palette.warningInk}
        lineWidth={4} toneMapped={false} depthWrite={false} renderOrder={4} />}
      <MapLabel position={[point[0], point[1] + .35, point[2]]} layer={28}>
        <span className="map-tag barrier-tag"><TriangleAlert size={13} /> Affected segment</span>
      </MapLabel>
    </group>
  })
}

export function RouteLayers({ personal, floor, navigation, metrics, first, showLabels, showRoutes }: { personal: boolean; floor: SceneFloor; navigation: boolean; metrics?: Metrics; first: boolean; showLabels: boolean; showRoutes: boolean }) {
  const { routes, disruption, preview } = useSimulator(useShallow(state => ({
    routes: state.routes, disruption: state.disruption, preview: state.preview,
  })))
  return (
    <>
      {navigation && <>
        {!personal && showRoutes && showLabels && routes?.conventional && <Path route={routes.conventional} floor={floor} accessible={false} />}
        {showLabels && showRoutes && disruption && <><Path route={disruption.original} floor={floor} accessible={false} variant="original" />
          <AffectedSegments disruption={disruption} floor={floor} /></>}
        {!personal && showRoutes && showLabels && routes?.uncertain_alternative && <Path route={routes.uncertain_alternative} floor={floor} accessible={false} variant="uncertain" />}
        {showRoutes && routes?.accessible && <Path route={routes.accessible} floor={floor} accessible />}
        {showRoutes && routes?.recovery_prefix && <RecoveryPrefix floor={floor} prefix={routes.recovery_prefix} />}
        {preview && <Path route={preview} floor={floor} accessible={false} variant="preview" />}
        {showLabels && <Anchors floor={floor} />}
      </>}
      {!navigation && metrics && <AnalysisMarkers floor={floor} metrics={metrics} />}
      {showLabels && <>{isMall && <LiftTags floor={floor} />}<RestTags floor={floor} /></>}
      <Barriers floor={floor} />
      <Visitor floor={floor} show={navigation && !first} marker={showLabels} />
    </>
  )
}
