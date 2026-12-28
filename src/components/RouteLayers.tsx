import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import { Accessibility, ArrowDownUp, CircleAlert, DoorOpen, Flag, Footprints, MapPin, PersonStanding, TriangleAlert } from 'lucide-react'
import { Group } from 'three'
import { useShallow } from 'zustand/react/shallow'
import { MapLabel } from './MapLabel'
import type { Metrics } from '../simulation/api'
import { defaultFeatures, features, mall, nodes, positionOf, type Floor, type Position, type Route } from '../simulation/mall'
import { rawProgress } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const profileIcons = { pedestrian: Footprints, elderly: PersonStanding, wheelchair: Accessibility }

function Dot({ position, color }: { position: Position; color: string }) {
  return (
    <group position={position} rotation-x={-Math.PI / 2}>
      <mesh><circleGeometry args={[.39, 28]} /><meshBasicMaterial color="white" /></mesh>
      <mesh position-z={.004}><circleGeometry args={[.27, 24]} /><meshBasicMaterial color={color} /></mesh>
    </group>
  )
}

function Path({ route, floor, accessible }: { route: Route; floor: Floor; accessible: boolean }) {
  const parts: Position[][] = []
  let part: Position[] = []
  route.nodes.forEach((id, index) => {
    if (floor !== 'all' && nodes[id].floor !== floor) {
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
  return parts.filter(segment => segment.length > 1).map((segment, index) => (
    <group key={index}>
      {accessible && <Line points={segment} color="#fbfff6" lineWidth={6.4} depthWrite={false} renderOrder={2} toneMapped={false} />}
      <Line points={segment} color={accessible ? '#0e9863' : '#3878ed'} lineWidth={accessible ? 4.1 : 3.15} dashed={!accessible} dashSize={.44} gapSize={.28} depthWrite={false} renderOrder={3} toneMapped={false} />
    </group>
  ))
}

function Anchors({ floor }: { floor: Floor }) {
  const { start, end } = useSimulator(useShallow(state => ({ start: state.start, end: state.end })))
  return (
    <>
      {[start, end].map((id, index) => {
        if (id === start && index === 1) return null
        const node = nodes[id]
        if (floor !== 'all' && floor !== node.floor) return null
        const Icon = !index ? MapPin : node.kind === 'exit' ? DoorOpen : Flag
        const [x, y, z] = positionOf(id, floor, .24)
        return (
          <group key={index}>
            <Dot position={[x, y, z]} color={index ? '#514b6a' : '#0b8956'} />
            <MapLabel position={[x, y + (index ? .58 : .7), z + (index ? 0 : .65)]} layer={27}>
              <span className={'map-tag ' + (index ? 'destination-tag' : 'origin-tag')}><Icon size={13} strokeWidth={2.3} />{node.label}</span>
            </MapLabel>
          </group>
        )
      })}
    </>
  )
}

function LiftTags({ floor }: { floor: Floor }) {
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

export function Barriers({ floor }: { floor: Floor }) {
  const changes = useSimulator(state => state.changes)
  return mall.edges.map(edge => {
    const featureId = 'feature' in edge ? edge.feature : undefined
    if (!featureId || featureId === 'proposed_ramp' || (changes[featureId] ?? defaultFeatures[featureId])) return null
    const a = nodes[edge.from], b = nodes[edge.to]
    if (floor !== 'all' && a.floor !== floor && b.floor !== floor) return null
    const from = positionOf(edge.from, floor, .18), to = positionOf(edge.to, floor, .18)
    const vertical = a.floor !== b.floor
    const anchor = vertical ? (floor === 0 ? from : to) : from.map((value, i) => (value + to[i]) / 2) as Position
    const label = features.find(feature => feature.id === featureId)!.label
    const radians = Math.atan2(b.x - a.x, b.z - a.z)
    const stops = vertical ? (floor === 'all' ? [from, to] : [anchor]) : [anchor]
    return (
      <group key={featureId}>
        {stops.map((point, index) => (
          <group position={point} key={index} rotation-y={radians}>
            <mesh rotation-x={-Math.PI / 2}><ringGeometry args={[.58, .71, 32]} /><meshBasicMaterial color="#d74641" /></mesh>
            <mesh position-y={.34}><boxGeometry args={[1.05, .22, .13]} /><meshStandardMaterial color="#db4e45" /></mesh>
            <mesh position={[-.38, .15, 0]}><boxGeometry args={[.08, .3, .16]} /><meshStandardMaterial color="#aa4b42" /></mesh>
            <mesh position={[.38, .15, 0]}><boxGeometry args={[.08, .3, .16]} /><meshStandardMaterial color="#aa4b42" /></mesh>
          </group>
        ))}
        {(floor === 'all' || !vertical) && <Line points={[from, to]} color="#d34a41" dashed dashSize={.33} gapSize={.23} lineWidth={2.9} toneMapped={false} />}
        <MapLabel position={[anchor[0], anchor[1] + 1.08, anchor[2]]} layer={29}>
          <span className="map-tag barrier-tag"><CircleAlert size={12} />{label} closed</span>
        </MapLabel>
      </group>
    )
  })
}

function Visitor({ floor, show }: { floor: Floor; show: boolean }) {
  const group = useRef<Group>(null)
  const heading = useRef<Group>(null)
  const left = useRef<Group>(null)
  const right = useRef<Group>(null)
  const invalidate = useThree(state => state.invalidate)
  const profile = useSimulator(state => state.profile)
  const start = useSimulator(state => state.start)
  const wheelchair = profile === 'wheelchair'
  const Icon = profileIcons[profile]

  useEffect(() => useSimulator.subscribe((state, previous) => {
    if (state.status !== previous.status || state.motion !== previous.motion || state.loading !== previous.loading) invalidate()
  }), [invalidate])

  useFrame(({ clock }, delta) => {
    const body = group.current!, facing = heading.current!
    const simulation = useSimulator.getState()
    simulation.tick(delta)
    const motion = useSimulator.getState().motion
    const leg = motion.legs[motion.index]
    let position = positionOf(motion.node, floor, .12)
    let visible = floor === 'all' || nodes[motion.node].floor === floor
    const moving = simulation.status === 'running' && !simulation.loading
    if (leg) {
      const percent = rawProgress(leg, motion.progress)
      const from = positionOf(leg.edge.from, floor, .12), to = positionOf(leg.edge.to, floor, .12)
      const direction = leg.to < leg.from ? -1 : 1
      position = from.map((value, i) => value + (to[i] - value) * percent) as Position
      if (Math.abs(to[0] - from[0]) + Math.abs(to[2] - from[2]) > .01) {
        facing.rotation.y = Math.atan2((to[0] - from[0]) * direction, (to[2] - from[2]) * direction)
      }
      if (floor !== 'all') visible = (nodes[leg.edge.from].floor === floor && percent < .18) || (nodes[leg.edge.to].floor === floor && percent > .82) || (nodes[leg.edge.from].floor === floor && nodes[leg.edge.to].floor === floor)
    }
    body.position.set(...position)
    body.visible = show && visible
    const stride = moving && leg && !leg.edge.elevator ? Math.sin(clock.elapsedTime * 9 * simulation.speed) * .34 : 0
    if (left.current) left.current.rotation.x = stride
    if (right.current) right.current.rotation.x = -stride
    if (moving) invalidate()
  }, -1)

  return (
    <group ref={group} position={positionOf(start, floor, .12)}>
      <group ref={heading}>
        <mesh position={[0, wheelchair ? .99 : 1.33, 0]} castShadow><sphereGeometry args={[.15, 12, 10]} /><meshStandardMaterial color="#c78f70" /></mesh>
        <mesh position={[0, wheelchair ? .76 : .94, 0]} castShadow><capsuleGeometry args={[.17, .22, 4, 8]} /><meshStandardMaterial color={profile === 'elderly' ? '#95699c' : '#22795d'} /></mesh>
        {wheelchair ? <>
          <mesh position={[0, .32, .07]} castShadow><boxGeometry args={[.44, .09, .55]} /><meshStandardMaterial color="#3c524b" /></mesh>
          <mesh position={[0, .49, -.23]} castShadow><boxGeometry args={[.43, .42, .075]} /><meshStandardMaterial color="#40514a" /></mesh>
          {[-.25, .25].map(x => <group key={x} position={[x, .28, -.095]} rotation-y={Math.PI / 2}>
            <mesh castShadow><torusGeometry args={[.24, .038, 6, 20]} /><meshStandardMaterial color="#263831" /></mesh>
            <mesh><circleGeometry args={[.16, 12]} /><meshStandardMaterial color="#b3c2b9" side={2} /></mesh>
          </group>)}
          <mesh position={[.14, .10, .26]} rotation-z={Math.PI / 2}><cylinderGeometry args={[.09, .09, .28, 10]} /><meshStandardMaterial color="#394941" /></mesh>
        </> : <>
          <group ref={left} position={[-.1, .66, 0]}><mesh position-y={-.29} castShadow><capsuleGeometry args={[.069, .45, 3, 7]} /><meshStandardMaterial color="#425650" /></mesh></group>
          <group ref={right} position={[.1, .66, 0]}><mesh position-y={-.29} castShadow><capsuleGeometry args={[.069, .45, 3, 7]} /><meshStandardMaterial color="#425650" /></mesh></group>
          {profile === 'elderly' && <mesh position={[.26, .33, .25]} rotation-z={-.12}><cylinderGeometry args={[.026, .026, .63, 8]} /><meshStandardMaterial color="#7e6752" /></mesh>}
        </>}
      </group>
      {show && <MapLabel position={[0, 1.54, 0]} layer={26}>
        <VisitorMarker floor={floor} Icon={Icon} />
      </MapLabel>}
    </group>
  )
}

function VisitorMarker({ floor, Icon }: { floor: Floor; Icon: typeof Accessibility }) {
  const current = useSimulator(state => {
    const leg = state.motion.legs[state.motion.index]
    if (!leg) return nodes[state.motion.node].floor
    const progress = rawProgress(leg, state.motion.progress)
    if (nodes[leg.edge.from].floor === nodes[leg.edge.to].floor) return nodes[leg.edge.from].floor
    return progress < .18 ? nodes[leg.edge.from].floor : progress > .82 ? nodes[leg.edge.to].floor : -1
  })
  return floor === 'all' || current === floor ? <span className="visitor-pin"><Icon size={15} /></span> : null
}

function AnalysisMarkers({ floor, metrics }: { floor: Floor; metrics: Metrics }) {
  const critical = new Set(metrics.impacts.filter(feature => feature.available && feature.lost.length).map(feature => feature.id))
  return <>
    {metrics.inaccessible.filter(id => floor === 'all' || nodes[id].floor === floor).map(id => {
      const [x, y, z] = positionOf(id, floor, .22)
      return <group key={id}>
        <Dot position={[x, y, z]} color="#c95349" />
        <MapLabel position={[x, y + .95, z]} layer={27}>
          <span className="map-tag barrier-tag"><CircleAlert size={12} />{nodes[id].label}</span>
        </MapLabel>
      </group>
    })}
    {mall.edges.map(edge => {
      const feature = 'feature' in edge ? edge.feature : undefined
      if (!feature || !critical.has(feature)) return null
      if (floor !== 'all' && nodes[edge.from].floor !== floor && nodes[edge.to].floor !== floor) return null
      const a = positionOf(edge.from, floor, .23)
      const b = positionOf(edge.to, floor, .23)
      const [x, y, z] = floor === 'all' ? b : nodes[edge.from].floor === floor ? a : b
      const label = features.find(item => item.id === feature)?.label
      return <group key={feature}>
        {nodes[edge.from].floor === nodes[edge.to].floor && <Line points={[a, b]} color="#c28b3e" lineWidth={4} toneMapped={false} />}
        <Dot position={[x, y, z]} color="#c28b3e" />
        <MapLabel position={[x, y + .9, z]} layer={27}>
          <span className="map-tag critical-tag"><TriangleAlert size={12} />{label}</span>
        </MapLabel>
      </group>
    })}
  </>
}

export function RouteLayers({ floor, navigation, metrics }: { floor: Floor; navigation: boolean; metrics?: Metrics }) {
  const routes = useSimulator(state => state.routes)
  return (
    <>
      {navigation && <>
        {routes?.conventional && <Path route={routes.conventional} floor={floor} accessible={false} />}
        {routes?.accessible && <Path route={routes.accessible} floor={floor} accessible />}
        <Anchors floor={floor} />
      </>}
      {!navigation && metrics && <AnalysisMarkers floor={floor} metrics={metrics} />}
      <LiftTags floor={floor} />
      <Barriers floor={floor} />
      <Visitor floor={floor} show={navigation} />
    </>
  )
}
