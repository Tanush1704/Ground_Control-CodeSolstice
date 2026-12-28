import { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, InstancedMesh, MathUtils, Object3D } from 'three'
import { palette } from '../palette'
import { FloorFinish, MallSigns, Sign } from './MallFinishes'
import { liftDoorOffset, makeFloor, type Shape } from '../simulation/geometry'
import { floorY, showsFloor, type SceneFloor, type Position } from '../simulation/mall'
import { motionFloor, motionPosition } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const floorGeometry = [makeFloor(0), makeFloor(1)].map(shapes => {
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
      {[-11, 11].flatMap(x => [-.92, .92].map(dx =>
        <Block key={x + dx} at={[x + dx, y / 2, -2.60]} size={[.09, y, .09]} color="#9bb9a8" />,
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
          {level === 1 && proposed && <ProposedRamp />}
          {floor === 'building' && level === 1 && <SoffitLights />}
        </group>
      ))}
      {typeof floor !== 'number' && <VerticalLinks floor={floor} />}
      <LiftPlatforms floor={floor} />
    </>
  )
}

function ProposedRamp() {
  return <group>
    <Block at={[-9.8, .052, 4.03]} size={[3.4, .104, 1.25]} color="#9aab7c" />
    {[-.6, .6].map(offset => <group key={offset}>
      <Block at={[-9.8, .11, 4.03 + offset]} size={[3.4, .025, .06]} color={palette.lime} />
      <Block at={[-9.18, .34, 4.03 + offset]} size={[2.16, .05, .045]} color={palette.ink} />
      {[-10.2, -8.2].map(x => <Block key={x} at={[x, .18, 4.03 + offset]} size={[.035, .35, .035]} color={palette.ink} />)}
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

function LiftPlatforms({ floor }: { floor: SceneFloor }) {
  return <>{[-11, 11].map((x, index) =>
    <LiftPlatform key={x} x={x} lift={index ? 'east_lift' : 'west_lift'} floor={floor} />,
  )}</>
}

function LiftPlatform({ x, lift, floor }: { x: number; lift: string; floor: SceneFloor }) {
  const resting = useRef<Group>(null)
  const moving = useRef<Group>(null)
  const cabinDoors = useRef<Group>(null)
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
        <Block key={level} at={[x, floorY(level, floor) - .13, -2]} size={[1.78, .26, 1.32]} color="#bfd3c2" />,
      )}
    </group>
    {[0, 1].filter(level => showsFloor(floor, level)).map(level =>
      <LiftDoors key={level} x={x} lift={lift} level={level} floor={floor} />,
    )}
    <group ref={moving} visible={false}>
      <Block at={[x, -.13, -2]} size={[1.78, .26, 1.32]} color="#b1c9b7" />
      <Block at={[x, 1, -2.62]} size={[1.78, 2, .13]} color="#c6d8cc" />
      <Block at={[x, 2.07, -2]} size={[1.78, .08, 1.30]} color="#bcc9c0" />
      <mesh position={[x, 2.015, -1.89]}>
        <boxGeometry args={[1.18, .035, .15]} /><meshBasicMaterial color="#fff1d2" toneMapped={false} />
      </mesh>
      {[-.83, .83].map(side => <group key={side}>
        <Block at={[x + side, .98, -2.05]} size={[.09, 1.96, 1.1]} color="#aebfb5" />
        <Block at={[x + side * .89, .88, -2.02]} size={[.055, .055, .83]} color={palette.ink} />
      </group>)}
      <group ref={cabinDoors}>
        {[-.394, .394].map(side => <group key={side} position={[x + side, 1, -1.365]}>
          <mesh>
            <boxGeometry args={[.79, 1.99, .046]} /><meshStandardMaterial color="#c3cbc8" metalness={.28} roughness={.44} />
          </mesh>
          <mesh position={[0, -.71, -.026]}>
            <boxGeometry args={[.74, .17, .012]} /><meshStandardMaterial color="#758780" metalness={.25} roughness={.51} />
          </mesh>
        </group>)}
        <Sign label={lift === 'west_lift' ? 'West lift' : 'East lift'} width={.43} height={.115}
          at={[x - .37, 1.30, -1.394]} facing={-1} accent={palette.lime} />
      </group>
    </group>
  </>
}

function LiftDoors({ x, lift, level, floor }: { x: number; lift: string; level: number; floor: SceneFloor }) {
  const group = useRef<Group>(null)
  const available = useSimulator(state => state.changes[lift] !== false)
  useFrame(({ invalidate }, delta) => {
    const { motion } = useSimulator.getState()
    const [px, , pz] = motionPosition(motion, 'building')
    const leg = motion.legs[motion.index]
    const arriving = motionFloor(motion) === level
    const clearing = Boolean(leg?.exitOnly && leg.edge.elevator === lift)
    const { displacement, immediate } = liftDoorOffset(px - x, pz, arriving, available, clearing)
    const [left, right] = group.current!.children
    const offset = immediate ? displacement : MathUtils.damp(right.position.x, displacement, 13, Math.min(delta, .06))
    left.position.x = -offset
    right.position.x = offset
    if (Math.abs(offset - displacement) > .008) invalidate()
  }, -.75)
  return <group position={[x, floorY(level, floor), -1.29]}>
    <group ref={group}>
      {[-1, 1].map(side => <group key={side} position-x={side * .41}>
        <mesh position-y={.995} castShadow receiveShadow>
          <boxGeometry args={[.8, 1.98, .047]} />
          <meshStandardMaterial color="#a4b0aa" metalness={.42} roughness={.38} />
        </mesh>
        <mesh position={[side * -.31, 1.03, .024]}>
          <boxGeometry args={[.023, 1.7, .01]} />
          <meshStandardMaterial color="#e4eae4" metalness={.36} roughness={.31} />
        </mesh>
      </group>)}
    </group>
    <mesh position={[.95, 1.29, .086]}>
      <boxGeometry args={[.078, .045, .02]} />
      <meshBasicMaterial color={available ? palette.lime : palette.coral} toneMapped={false} />
    </mesh>
  </group>
}
