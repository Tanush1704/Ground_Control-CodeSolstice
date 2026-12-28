import { duration, featureById, features, mall, nodes } from './mall'
import { currentRest, exitNode, nextRest, legDistance, legVector, type Motion } from './motion'

export type Instruction = { icon: 'ahead' | 'left' | 'right' | 'turn' | 'lift' | 'flag' | 'warning' | 'rest'; text: string; detail: string }
export const floorName = (level: number) => mall.floors.find(floor => floor.id === level)?.label ?? 'Mall'

export function nextInstruction(motion: Motion, end: string): Instruction {
  const leg = motion.legs[motion.index]
  const target = nodes[end].label ?? 'Destination'
  const resting = currentRest(motion)
  if (resting) return {
    icon: 'rest',
    text: 'Rest at ' + featureById[resting.feature].label,
    detail: duration(Math.ceil(resting.seconds - (motion.restElapsed ?? 0))) + ' remaining',
  }
  if (!leg) return { icon: 'flag', text: target, detail: floorName(nodes[end].floor) }
  const next = motion.legs[motion.index + 1]
  const distance = Math.max(1, Math.ceil(legDistance(leg) * (1 - motion.progress))) + ' m'
  if (leg.exitOnly) return {
    icon: 'warning',
    text: leg.edge.elevator ? 'Clearing to the nearest landing' : 'Clearing the blocked segment',
    detail: 'Safe waypoint in ' + distance,
  }
  const stop = nextRest(motion)
  if (stop?.index === motion.index + 1) return {
    icon: 'rest', text: 'Approach ' + featureById[stop.feature].label, detail: 'Rest stop in ' + distance,
  }
  if (leg.edge.elevator) return {
    icon: 'lift', text: 'Ride the ' + features.find(item => item.id === leg.edge.elevator)?.label.toLowerCase(),
    detail: 'Exit at ' + floorName(nodes[exitNode(leg)].floor).toLowerCase(),
  }
  if (next?.edge.elevator) return {
    icon: 'lift', text: 'Board the ' + features.find(item => item.id === next.edge.elevator)?.label.toLowerCase(),
    detail: 'Elevator in ' + distance,
  }
  if (next) {
    const a = legVector(leg), b = legVector(next)
    const angle = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z)
    if (Math.abs(angle) > 2.6) return { icon: 'turn', text: 'Turn around', detail: 'In ' + distance }
    if (Math.abs(angle) > .42) return { icon: angle > 0 ? 'right' : 'left', text: angle > 0 ? 'Turn right' : 'Turn left', detail: 'In ' + distance }
    if (next.edge.stairs) return { icon: 'ahead', text: 'Take the stairs', detail: 'In ' + distance }
    return { icon: 'ahead', text: 'Continue ahead', detail: 'Next waypoint in ' + distance }
  }
  return { icon: 'flag', text: 'Continue to ' + target, detail: 'Destination in ' + distance }
}
