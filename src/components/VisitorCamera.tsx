import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, MathUtils, PerspectiveCamera, Ray, Vector3 } from 'three'
import { makeFloor } from '../simulation/geometry'
import { floorY, isMall, mall, profiles, type CameraMode } from '../simulation/mall'
import { currentRest, legVector, motionPosition } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const walls = (isMall ? [0, 1] : []).flatMap(floor => makeFloor(floor).filter(shape => shape.wall).map(shape => {
  const [x, y, z] = shape.at
  const [dx, dy, dz] = shape.size.map(value => value / 2 + .09)
  const level = floorY(floor, 'building')
  return new Box3(new Vector3(x - dx, y + level - dy, z - dz), new Vector3(x + dx, y + level + dy, z + dz))
}))

export function VisitorCamera({ mode }: { mode: CameraMode }) {
  const { set, get, size, invalidate } = useThree()
  const view = useMemo(() => new PerspectiveCamera(65, 1, .07, 100), [])
  const prior = useRef(get().camera)
  const yaw = useRef(0)
  const ready = useRef(false)
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const vectors = useMemo(() => ({
    eye: new Vector3(), target: new Vector3(), goal: new Vector3(), hit: new Vector3(),
    ray: new Ray(), forward: new Vector3(),
  }), [])
  const active = mode !== 'overview'
  useLayoutEffect(() => {
    if (!active) return
    ready.current = false
    const overview = prior.current
    set({ camera: view })
    invalidate(4)
    return () => { set({ camera: overview }); invalidate() }
  }, [active, set, invalidate, view])
  useLayoutEffect(() => {
    view.aspect = size.width / Math.max(size.height, 1)
    view.updateProjectionMatrix()
    invalidate(2)
  }, [size.height, size.width, view, invalidate])
  useEffect(() => {
    const frame = requestAnimationFrame(() => invalidate(3))
    return () => cancelAnimationFrame(frame)
  }, [mode, invalidate])

  useFrame(({ invalidate }, delta) => {
    if (!active) return
    const state = useSimulator.getState()
    const { motion } = state
    const leg = motion.legs[motion.index]
    const heading = leg ?? motion.legs[motion.index - 1]
    const stop = currentRest(motion)
    const seat = stop && mall.restAreas.find(site => site.feature === stop.feature)
    const vector = seat ? { x: seat.offset[0], z: seat.offset[1] } : heading ? legVector(heading) : { x: 0, z: -1 }
    const goalYaw = leg?.edge.elevator ? Math.PI - (mode === 'first' ? .2 : 0) : Math.hypot(vector.x, vector.z) > .01 ? Math.atan2(vector.x, -vector.z) : yaw.current
    const weight = reduced || !ready.current ? 1 : 1 - Math.exp(-10 * Math.min(.075, delta))
    const turn = Math.atan2(Math.sin(goalYaw - yaw.current), Math.cos(goalYaw - yaw.current))
    yaw.current += turn * weight

    const { eye, target, goal, hit, ray, forward } = vectors
    const height = profiles.find(profile => profile.id === state.profile)!.eyeHeight
    eye.set(...motionPosition(motion, 'building'))
    eye.y += height
    forward.set(Math.sin(yaw.current), 0, -Math.cos(yaw.current))
    if (mode === 'first') {
      view.position.copy(eye)
      target.copy(eye).addScaledVector(forward, seat ? Math.hypot(...seat.offset) : 4)
      target.y -= seat ? Math.max(.24, height - .68) : .24
    } else {
      goal.copy(eye).addScaledVector(forward, leg?.edge.elevator ? -.8 : -3.2)
      goal.y += leg?.edge.elevator ? .2 : .9
      if (ready.current) goal.lerp(view.position, 1 - weight)
      ray.origin.copy(eye)
      ray.direction.copy(goal).sub(eye).normalize()
      let range = eye.distanceTo(goal)
      for (const wall of walls) {
        if (ray.intersectBox(wall, hit)) range = Math.min(range, Math.max(.22, eye.distanceTo(hit) - .17))
      }
      ray.at(range, view.position)
      target.copy(eye).addScaledVector(forward, 1.6)
      target.y -= .39
      if (view.position.distanceToSquared(goal) > .0001 && state.status === 'running') invalidate()
    }
    view.fov = MathUtils.lerp(view.fov, mode === 'first' ? 67 : 56, weight)
    view.updateProjectionMatrix()
    view.lookAt(target)
    ready.current = true
    if (Math.abs(turn) > .009 || Math.abs(view.fov - (mode === 'first' ? 67 : 56)) > .03) invalidate()
  }, -.5)
  return null
}
