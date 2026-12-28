import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, InstancedMesh, MathUtils, Object3D, Shape as ThreeShape } from 'three'
import { palette } from '../palette'
import { FloorFinish, MallSigns, Sign } from './MallFinishes'
import { liftDoorOffset, makeFloor, type Shape } from '../simulation/geometry'
import { defaultFeatures, isMall, floorY, lifts, mall, nodes, ramps, showsFloor, type SceneFloor, type Position } from '../simulation/mall'
import { motionFloor, motionPosition } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const floorGeometry = (isMall ? [makeFloor(0), makeFloor(1)] : []).map(shapes => {
  const batches: Record<string, Shape[]> = {}
  const stone = shapes.filter(shape => shape.finish === 'stone')
  for (const shape of shapes) {
    if (shape.finish === 'stone') continue
    const key = [shape.kind, shape.color, shape.finish].join(':')
    const batch = batches[key] ??= []
    batch.push(shape)
  }
  return { stone, batches: Object.entries(batches) }
})

function Batch({ shapes }: { shapes: Shape[] }) {
  const instances = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = instances.current!
    const model = new Object3D()
    shapes.forEach(({ at, size, rotation }, index) => {
      model.position.set(...at)
      model.scale.set(...size)
      model.rotation.y = rotation || 0
      model.updateMatrix()
      mesh.setMatrixAt(index, model.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [shapes])
  const { kind, color, finish } = shapes[0]
  const glass = finish === 'glass'
  const metal = finish === 'metal'
  const light = finish === 'light'
  return (
    <instancedMesh ref={instances} args={[undefined, undefined, shapes.length]} castShadow={!glass && !light} receiveShadow={!glass}>
      {kind === 'box' && <boxGeometry args={[1, 1, 1]} />}
      {kind === 'round' && <cylinderGeometry args={[.5, .5, 1, 12]} />}
      {kind === 'leaves' && <icosahedronGeometry args={[.5, 1]} />}
      <meshStandardMaterial color={color} roughness={metal ? .42 : glass ? .2 : .79} metalness={metal ? .32 : 0}
        transparent={glass} opacity={glass ? .43 : 1} depthWrite={!glass} emissive={light ? color : '#000000'} emissiveIntensity={light ? .65 : 0} />
    </instancedMesh>
  )
}

function Block({ at, size, color }: { at: Position; size: Position; color: string }) {
  return <mesh position={at} castShadow receiveShadow><boxGeometry args={size} /><meshStandardMaterial color={color} /></mesh>
}

function VerticalLinks({ floor }: { floor: SceneFloor }) {
  const y = floorY(1, floor)
  const count = 20
  return (
    <group>
      {Array.from({ length: count }, (_, i) => {
        const top = (i + 1) * y / count
        const z = 2 - 3 * (i + .5) / count
        return <Block key={i} at={[0, top - .14, z]} size={[1.46, .28, .173]} color={i % 2 ? '#aebcae' : '#c2cdc0'} />
      })}
      {Array.from({ length: count }, (_, i) => {
        const top = (i + 1) * y / count
        const z = 1.7 - 2.7 * (i + .5) / count
        return <Block key={i} at={[6.1, top - .14, z]} size={[1.45, .28, .156]} color={i % 2 ? '#8b9c91' : '#9caaa1'} />
      })}
      {[{ x: 0, run: 3, start: 2 }, { x: 6.1, run: 2.7, start: 1.7 }].map(({ x, run, start }) =>
        <group key={x}>
          {[-.77, .77].map(side => <group key={side}>
            <mesh position={[x + side, y / 2 + .86, start - run / 2]} rotation-x={Math.atan2(y, run)} castShadow>
              <boxGeometry args={[.065, .075, Math.hypot(y, run)]} />
              <meshStandardMaterial color={palette.ink} roughness={.47} />
            </mesh>
            {[.06, .33, .66, .94].map(fraction => <Block key={fraction}
              at={[x + side, fraction * y + .43, start - fraction * run]} size={[.055, .85, .055]} color="#71857a" />)}
          </group>)}
          <mesh position={[x, .023, start + .21]} receiveShadow>
            <boxGeometry args={[1.41, .022, .18]} />
            <meshStandardMaterial color={palette.coral} />
          </mesh>
        </group>,
      )}
      {lifts.flatMap(([key, lift]) => [-1, 1].map(side =>
        <Block key={key + side} at={[lift.x + side * (lift.cabinWidth / 2 + .04), y / 2, lift.front - lift.cabinDepth]}
          size={[.07, y, .07]} color="#9bb9a8" />,
      ))}
    </group>
  )
}

export function MallGeometry({ floor, proposed }: { floor: SceneFloor; proposed: boolean }) {
  return (
    <>
      {floorGeometry.map(({ stone, batches }, level) => showsFloor(floor, level) && (
        <group key={level} position-y={floorY(level, floor)}>
          {batches.map(([key, shapes]) => <Batch key={key} shapes={shapes} />)}
          {stone.map(shape => <FloorFinish key={shape.at.join(':')} shape={shape} />)}
          <MallSigns level={level} />
          {level === 0 && <><RampVisual ramp={ramps.washroom_ramp} /><RestFurniture />
            <Block at={[-3, .48, 5.48]} size={[1.42, .96, .48]} color={palette.ink} />
            <Sign label="ATRIUM RECEPTION" width={1.45} at={[-3, 1.24, 5.45]} facing={-1} />
            <Sign label="ATRIUM RECEPTION" width={1.45} at={[-3, 1.24, 5.50]} /></>}
          {level === 1 && proposed && <RampVisual ramp={ramps.proposed_ramp} handrails />}
          {floor === 'building' && level === 1 && <SoffitLights />}
        </group>
      ))}
      {typeof floor !== 'number' && <VerticalLinks floor={floor} />}
      <LiftPlatforms floor={floor} />
    </>
  )
}

function RestFurniture() {
  const changes = useSimulator(state => state.changes)
  return <>{mall.restAreas.map(site => {
    const marker = nodes[site.node]
    const installed = defaultFeatures[site.feature]
    const available = changes[site.feature] ?? installed
    if (!installed && !available) return null
    return <group key={site.feature} position={[marker.x + site.offset[0], 0, marker.z + site.offset[1]]}
      rotation-y={site.rotation * Math.PI / 180}>
      <Block at={[0, .012, 0]} size={[2.45, .022, 1.06]} color="#d7e1d4" />
      {[-.19, -.063, .063, .19].map(z =>
        <Block key={z} at={[0, .47, z]} size={[1.72, .055, .105]} color="#a77b57" />)}
      {[-.68, .68].map(x => <group key={x}>
        <Block at={[x, .225, 0]} size={[.075, .45, .42]} color={palette.ink} />
        {site.back && <Block at={[x, .703, .203]} size={[.065, .49, .068]} color={palette.ink} />}
        {site.armrests && <>
          <Block at={[x, .56, -.115]} size={[.055, .18, .058]} color={palette.ink} />
          <Block at={[x, .637, -.027]} size={[.078, .049, .36]} color={palette.ink} />
        </>}
      </group>)}
      {site.back && [.69, .816].map(y =>
        <Block key={y} at={[0, y, .22]} size={[1.72, .085, .056]} color="#b48961" />)}
      {!available && <Block at={[0, .55, 0]} size={[1.48, .1, .28]} color={palette.coral} />}
    </group>
  })}</>
}

function RampVisual({ ramp, handrails = false }: { ramp: typeof ramps.washroom_ramp; handrails?: boolean }) {
  const start = nodes[ramp.from], end = nodes[ramp.to]
  const run = Math.hypot(end.x - start.x, end.z - start.z)
  const section = useMemo(() => {
    const shape = new ThreeShape()
    shape.moveTo(0, 0)
    shape.lineTo(run, 0)
    shape.lineTo(run, ramp.rise)
    shape.lineTo(0, ramp.threshold)
    shape.closePath()
    return shape
  }, [run, ramp.rise, ramp.threshold])
  const width = ramp.clearWidth
  const grade = (ramp.rise - ramp.threshold) / run
  const surfaceY = (x: number) => ramp.threshold + x * grade
  const rotation = Math.atan2(start.z - end.z, end.x - start.x)
  return <group position={[start.x, 0, start.z]} rotation-y={rotation}>
    <mesh position-z={-width / 2} receiveShadow>
      <extrudeGeometry args={[section, { depth: width, bevelEnabled: false }]} />
      <meshStandardMaterial color="#879873" roughness={.9} />
    </mesh>
    {Array.from({ length: 9 }, (_, index) => {
      const x = (index + 1) * run / 10
      return <Block key={index} at={[x, surfaceY(x) + .003, 0]} size={[.02, .014, width - .04]} color="#c6cdb5" />
    })}
    {[-1, 1].map(side => <group key={side} position-z={side * (width / 2 + .025)}>
      <mesh position={[run / 2, surfaceY(run / 2) + .026, 0]} rotation-z={Math.atan(grade)}>
        <boxGeometry args={[run, .044, .038]} /><meshStandardMaterial color={palette.lime} />
      </mesh>
      {handrails && <>
        <Block at={[run * .41, .33 + surfaceY(run * .41), 0]} size={[run * .62, .045, .044]} color={palette.ink} />
        {[.15, .68].map(part => <Block key={part} at={[run * part, .165 + surfaceY(run * part), 0]} size={[.04, .33, .04]} color={palette.ink} />)}
      </>}
    </group>)}
  </group>
}

function SoffitLights() {
  return <group>
    {[-8.2, -4.2, 2.5, 8.1, 12.1].map(x => <mesh key={x} position={[x, -.554, -4.7]}>
      <boxGeometry args={[1.9, .034, .15]} />
      <meshBasicMaterial color="#fff0ce" toneMapped={false} />
    </mesh>)}
  </group>
}

type Lift = typeof mall.accessibility.lifts.west_lift

function LiftPlatforms({ floor }: { floor: SceneFloor }) {
  return <>{lifts.map(([id, fixture]) =>
    <LiftPlatform key={id} fixture={fixture} lift={id} floor={floor} />,
  )}</>
}

function LiftPlatform({ fixture, lift, floor }: { fixture: Lift; lift: string; floor: SceneFloor }) {
  const resting = useRef<Group>(null)
  const moving = useRef<Group>(null)
  const cabinDoors = useRef<Group>(null)
  const { x, front, cabinWidth, cabinDepth, clearWidth } = fixture
  const center = front - cabinDepth / 2
  const rear = front - cabinDepth
  useFrame(() => {
    const { motion } = useSimulator.getState()
    const leg = motion.legs[motion.index]
    const active = typeof floor !== 'number' && leg?.edge.elevator === lift
    resting.current!.visible = !active
    moving.current!.visible = active
    if (active) {
      moving.current!.position.y = motionPosition(motion, floor)[1] - .12
      cabinDoors.current!.visible = motionFloor(motion) === null
    }
  }, -.8)
  return <>
    <group ref={resting}>
      {[0, 1].filter(level => showsFloor(floor, level)).map(level =>
        <Block key={level} at={[x, floorY(level, floor) - .13, center]} size={[cabinWidth, .26, cabinDepth]} color="#bfd3c2" />,
      )}
    </group>
    {[0, 1].filter(level => showsFloor(floor, level)).map(level =>
      <LiftDoors key={level} fixture={fixture} lift={lift} level={level} floor={floor} />,
    )}
    <group ref={moving} visible={false}>
      <Block at={[x, -.13, center]} size={[cabinWidth, .26, cabinDepth]} color="#b1c9b7" />
      <Block at={[x, 1, rear - .03]} size={[cabinWidth + .1, 2, .06]} color="#c6d8cc" />
      <Block at={[x, 2.07, center]} size={[cabinWidth + .1, .08, cabinDepth]} color="#bcc9c0" />
      <mesh position={[x, 2.015, center]}>
        <boxGeometry args={[cabinWidth - .25, .035, .15]} /><meshBasicMaterial color="#fff1d2" toneMapped={false} />
      </mesh>
      {[-1, 1].map(side => <group key={side}>
        <Block at={[x + side * (cabinWidth / 2 + .035), .98, center]} size={[.07, 1.96, cabinDepth]} color="#aebfb5" />
        <Block at={[x + side * (cabinWidth / 2 - .062), .88, center]} size={[.055, .055, cabinDepth - .37]} color={palette.ink} />
      </group>)}
      <group ref={cabinDoors}>
        {[-1, 1].map(side => <group key={side} position={[x + side * clearWidth / 4, 1, front - .02]}>
          <mesh>
            <boxGeometry args={[clearWidth / 2, 1.99, .038]} /><meshStandardMaterial color="#c3cbc8" metalness={.28} roughness={.44} />
          </mesh>
          <mesh position={[0, -.71, -.023]}>
            <boxGeometry args={[clearWidth / 2 - .036, .17, .012]} /><meshStandardMaterial color="#758780" metalness={.25} roughness={.51} />
          </mesh>
        </group>)}
        <Sign label={lift === 'west_lift' ? 'West lift' : 'East lift'} width={clearWidth / 3} height={.105}
          at={[x - clearWidth / 4, 1.30, front - .045]} facing={-1} accent={palette.lime} />
      </group>
    </group>
  </>
}

function LiftDoors({ fixture, lift, level, floor }: { fixture: Lift; lift: string; level: number; floor: SceneFloor }) {
  const group = useRef<Group>(null)
  const { x, front, clearWidth, cabinWidth } = fixture
  const closed = clearWidth / 4
  const open = clearWidth / 2 + closed + .02
  const available = useSimulator(state => state.changes[lift] !== false)
  useFrame(({ invalidate }, delta) => {
    const { motion } = useSimulator.getState()
    const [px, , pz] = motionPosition(motion, 'building')
    const leg = motion.legs[motion.index]
    const arriving = motionFloor(motion) === level
    const clearing = Boolean(leg?.exitOnly && leg.edge.elevator === lift)
    const { displacement, immediate } = liftDoorOffset(px - x, pz, arriving, available, clearing)
    const goal = displacement > .5 ? open : closed
    const [left, right] = group.current!.children
    const offset = immediate ? goal : MathUtils.damp(right.position.x, goal, 13, Math.min(delta, .06))
    left.position.x = -offset
    right.position.x = offset
    if (Math.abs(offset - goal) > .008) invalidate()
  }, -.75)
  return <group position={[x, floorY(level, floor), front]}>
    <group ref={group}>
      {[-1, 1].map(side => <group key={side} position-x={side * closed}>
        <mesh position={[0, .995, -.05]} castShadow receiveShadow>
          <boxGeometry args={[clearWidth / 2 - .012, 1.98, .04]} />
          <meshStandardMaterial color="#a4b0aa" metalness={.42} roughness={.38} />
        </mesh>
      </group>)}
    </group>
    <mesh position={[cabinWidth / 2 + .01, 1.29, .086]}>
      <boxGeometry args={[.078, .045, .02]} />
      <meshBasicMaterial color={available ? palette.lime : palette.coral} toneMapped={false} />
    </mesh>
  </group>
}
