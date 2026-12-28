import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, InstancedMesh, Object3D } from 'three'
import { makeFloor, type Shape } from '../simulation/geometry'
import { floorY, showsFloor, type SceneFloor, type Position } from '../simulation/mall'
import { motionPosition } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const floorGeometry = [makeFloor(0), makeFloor(1)].map(shapes => {
  const batches: Record<string, Shape[]> = {}
  for (const shape of shapes) (batches[shape.kind + shape.color] ??= []).push(shape)
  return Object.values(batches)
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
  const { kind, color } = shapes[0]
  return (
    <instancedMesh ref={instances} args={[undefined, undefined, shapes.length]} castShadow receiveShadow>
      {kind === 'box' && <boxGeometry args={[1, 1, 1]} />}
      {kind === 'round' && <cylinderGeometry args={[.5, .5, 1, 12]} />}
      {kind === 'leaves' && <icosahedronGeometry args={[.5, 1]} />}
      <meshStandardMaterial color={color} roughness={0.86} />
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
      {[-11, 11].flatMap(x => [-.92, .92].map(dx =>
        <Block key={x + dx} at={[x + dx, y / 2, -2.60]} size={[.09, y, .09]} color="#9bb9a8" />,
      ))}
    </group>
  )
}

export function MallGeometry({ floor, proposed }: { floor: SceneFloor; proposed: boolean }) {
  const ramp = useMemo<Shape[]>(() => [
    { kind: 'box', at: [-9.8, .055, 4.03], size: [3.4, .11, 1.25], color: '#8faf92' },
    ...[-.63, .63].map((offset): Shape => ({ kind: 'box', at: [-9.18, .18, 4.03 + offset], size: [2.16, .19, .05], color: '#557d62' })),
  ], [])
  return (
    <>
      {floorGeometry.map((batches, level) => (showsFloor(floor, level)) && (
        <group key={level} position-y={floorY(level, floor)}>
          {batches.map(shapes => <Batch key={shapes[0].kind + shapes[0].color} shapes={shapes} />)}
          {level === 1 && proposed && <Batch shapes={ramp.filter(shape => shape.color === '#8faf92')} />}
          {level === 1 && proposed && <Batch shapes={ramp.filter(shape => shape.color === '#557d62')} />}
        </group>
      ))}
      {typeof floor !== 'number' && <VerticalLinks floor={floor} />}
      <LiftPlatforms floor={floor} />
    </>
  )
}

function LiftPlatforms({ floor }: { floor: SceneFloor }) {
  return <>{[-11, 11].map((x, index) =>
    <LiftPlatform key={x} x={x} lift={index ? 'east_lift' : 'west_lift'} floor={floor} />,
  )}</>
}

function LiftPlatform({ x, lift, floor }: { x: number; lift: string; floor: SceneFloor }) {
  const resting = useRef<Group>(null)
  const moving = useRef<Group>(null)
  useFrame(() => {
    const { motion } = useSimulator.getState()
    const leg = motion.legs[motion.index]
    const active = typeof floor !== 'number' && leg?.edge.elevator === lift
    resting.current!.visible = !active
    moving.current!.visible = active
    if (active) moving.current!.position.y = motionPosition(motion, floor)[1] - .12
  }, -.8)
  return <>
    <group ref={resting}>
      {[0, 1].filter(level => showsFloor(floor, level)).map(level =>
        <Block key={level} at={[x, floorY(level, floor) - .13, -2]} size={[1.78, .26, 1.32]} color="#bfd3c2" />,
      )}
    </group>
    <group ref={moving} visible={false}>
      <Block at={[x, -.13, -2]} size={[1.78, .26, 1.32]} color="#b1c9b7" />
      <Block at={[x, 1, -2.62]} size={[1.78, 2, .13]} color="#c6d8cc" />
      {[-.83, .83].map(side => <Block key={side} at={[x + side, .98, -2.05]} size={[.09, 1.96, 1.1]} color="#aec3b4" />)}
    </group>
  </>
}
