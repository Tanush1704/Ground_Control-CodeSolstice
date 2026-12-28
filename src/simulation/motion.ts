import { defaultFeatures, type Changes, type Leg } from './mall'

export type MotionLeg = { edge: Leg; from: number; to: number }
export type Motion = { legs: MotionLeg[]; index: number; progress: number; node: string }
export const atNode = (node: string): Motion => ({ node, legs: [], index: 0, progress: 0 })
export const rawProgress = ({ from, to }: MotionLeg, progress: number) => from + (to - from) * progress

export function handoff(motion: Motion, changes: Changes) {
  const leg = motion.legs[motion.index]
  if (!leg) return { node: motion.node, prefix: null, emergency: false }

  const progress = rawProgress(leg, motion.progress)
  const feature = leg.edge.elevator || leg.edge.feature
  const closed = feature ? !(changes[feature] ?? defaultFeatures[feature]) : false
  if (progress <= 0.00001) return { node: leg.edge.from, prefix: null, emergency: false }
  if (progress >= 0.99999) return { node: leg.edge.to, prefix: null, emergency: false }
  const exit = closed ? (progress >= .5 ? 1 : 0) : leg.to
  return {
    node: exit ? leg.edge.to : leg.edge.from,
    prefix: { edge: leg.edge, from: progress, to: exit },
    emergency: closed,
  }
}

export function advance(motion: Motion, travel: number): Motion {
  let { progress, index, node } = motion
  while (motion.legs[index]) {
    const leg = motion.legs[index]
    const length = leg.edge.distance * Math.abs(leg.to - leg.from)
    const remaining = (1 - progress) * length
    if (travel < remaining) return { ...motion, progress: progress + travel / length, index, node }
    node = leg.to ? leg.edge.to : leg.edge.from
    travel -= remaining
    index += 1
    progress = 0
  }
  return { ...motion, progress, index, node }
}
