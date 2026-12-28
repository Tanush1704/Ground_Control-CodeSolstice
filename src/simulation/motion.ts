import type { Segment } from './resilience'
import { defaultFeatures, nodes, positionOf, type Changes, type Leg, type RestStop, type Position, type SceneFloor } from './mall'

export type PlaybackStatus = 'ready' | 'running' | 'paused' | 'arrived' | 'blocked'
export type MotionLeg = { edge: Leg; from: number; to: number; exitOnly?: boolean }
export type Motion = {
  legs: MotionLeg[]
  index: number
  progress: number
  node: string
  previous?: string
  walked?: number
  rests?: RestStop[]
  restIndex?: number
  restElapsed?: number
  strandedSegment?: Segment
}
export const atNode = (node: string, previous?: string): Motion => ({ node, legs: [], index: 0, progress: 0, previous })
export const rawProgress = ({ from, to }: MotionLeg, progress: number) => from + (to - from) * progress
export const legDistance = ({ edge, from, to }: MotionLeg) => edge.distance * Math.abs(to - from)

export const legWalking = ({ edge, from, to }: MotionLeg) => (edge.walking_distance ?? 0) * Math.abs(to - from)
export function nextRest(motion: Motion) {
  return motion.rests?.[motion.restIndex ?? 0]
}
export function currentRest(motion: Motion) {
  const stop = nextRest(motion)
  return stop?.index === motion.index ? stop : undefined
}

export function restProgress(motion: Motion, time: number, changes: Changes): Motion {
  const stop = currentRest(motion)
  if (!stop || !(changes[stop.feature] ?? defaultFeatures[stop.feature])) return motion
  const elapsed = (motion.restElapsed ?? 0) + time
  return elapsed < stop.seconds
    ? { ...motion, restElapsed: elapsed }
    : { ...motion, walked: 0, restElapsed: 0, restIndex: (motion.restIndex ?? 0) + 1 }
}

export function isClosed(edge: Leg, changes: Changes) {
  return [edge.elevator, edge.feature, edge.gate, edge.boarding].some(feature => feature && !(changes[feature] ?? defaultFeatures[feature]))
}

export function handoff(motion: Motion, changes: Changes) {
  const leg = motion.legs[motion.index]
  if (!leg || currentRest(motion)) return { node: motion.node, prefix: null }

  const progress = rawProgress(leg, motion.progress)
  if (progress <= 0.00001) return { node: leg.edge.from, prefix: null }
  if (progress >= 0.99999) return { node: leg.edge.to, prefix: null }
  const closed = isClosed(leg.edge, changes)
  // A visitor already inside a changed segment can only clear to their side of the barrier.
  // An occupied elevator finishes at the nearer landing while closing to new journeys.
  const exit = closed ? (progress >= .5 ? 1 : 0) : leg.to
  return {
    node: exit ? leg.edge.to : leg.edge.from,
    prefix: { edge: leg.edge, from: progress, to: exit, exitOnly: closed },
  }
}

export function advance(motion: Motion, travel: number, changes: Changes): Motion {
  let { progress, index, node, previous, walked } = motion
  const stop = nextRest(motion)
  while (motion.legs[index] && index !== stop?.index) {
    const leg = motion.legs[index]
    if (isClosed(leg.edge, changes) && !leg.exitOnly) {
      const stopped = atNode(node, previous)
      return walked === undefined ? stopped : { ...stopped, walked }
    }
    const length = legDistance(leg)
    const remaining = (1 - progress) * length
    const portion = travel < remaining ? travel / length : 1 - progress
    if (walked !== undefined) walked += portion * legWalking(leg)
    if (travel < remaining) {
      progress += portion
      break
    }
    previous = leg.to ? leg.edge.from : leg.edge.to
    node = exitNode(leg)
    travel -= remaining
    index += 1
    progress = 0
  }
  const next = { ...motion, progress, index, node, previous }
  return walked === undefined ? next : { ...next, walked }
}

export function motionPosition(motion: Motion, floor: SceneFloor): Position {
  if (motion.strandedSegment) {
    const { source, target, progress } = motion.strandedSegment
    return interpolate(source, target, progress, floor)
  }
  const leg = motion.legs[motion.index]
  if (!leg || currentRest(motion)) return positionOf(motion.node, floor)
  return interpolate(leg.edge.from, leg.edge.to, rawProgress(leg, motion.progress), floor)
}

function interpolate(source: string, target: string, fraction: number, floor: SceneFloor): Position {
  const from = positionOf(source, floor), to = positionOf(target, floor)
  return [from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction, from[2] + (to[2] - from[2]) * fraction]
}

export function legVector(leg: MotionLeg) {
  const from = nodes[leg.edge.from], to = nodes[leg.edge.to]
  const direction = Math.sign(leg.to - leg.from)
  return { x: (to.x - from.x) * direction, z: (to.z - from.z) * direction }
}

export const exitNode = (leg: MotionLeg) => leg.to ? leg.edge.to : leg.edge.from

export function motionFloor(motion: Motion) {
  const leg = motion.legs[motion.index]
  if (!leg) return nodes[motion.node].floor
  const from = nodes[leg.edge.from].floor, to = nodes[leg.edge.to].floor
  if (from === to) return from
  const progress = rawProgress(leg, motion.progress)
  return progress < .18 ? from : progress > .82 ? to : null
}


export function plannedStatus(previous: PlaybackStatus, hasRoute: boolean, legs: MotionLeg[]): PlaybackStatus {
  if (!hasRoute) return legs.length && (previous === 'running' || legs[0].exitOnly) ? 'running' : 'blocked'
  if (!legs.length) return 'arrived'
  return previous === 'running' || previous === 'paused' ? previous : 'ready'
}
