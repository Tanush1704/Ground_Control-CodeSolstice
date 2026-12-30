import { activeBuilding } from './building'
import { duration, featureById, features, lifts, mall, nodes, ramps, type Leg } from './mall'
import { currentRest, exitNode, nextRest, legDistance, legVector, type Motion } from './motion'

export type Instruction = { icon: 'ahead' | 'left' | 'right' | 'turn' | 'lift' | 'flag' | 'warning' | 'rest'; text: string; detail: string }
export function floorName(level: number, floors: readonly { id: number; label: string }[] = mall.floors) {
  return floors.find(floor => floor.id === level)?.label ?? `Floor ${level}`
}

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

export function accessibilityCue(leg: Leg): string | null {
  const id = leg.boarding ?? leg.elevator
  const lift = lifts.find(([key]) => key === id)?.[1]
  if (lift && id && lift.clearWidth != null) return featureById[id].label + ' door · ' + lift.clearWidth + ' m clear'
  const ramp = Object.entries(ramps).find(([id]) => id === leg.feature)?.[1]
  if (ramp) {
    const a = nodes[ramp.from], b = nodes[ramp.to]
    const grade = 100 * (ramp.rise - ramp.threshold) / Math.hypot(a.x - b.x, a.z - b.z)
    return 'Ramp · ' + grade.toFixed(1) + '% slope'
  }
  if (leg.stairs) return 'Steps ahead'
  const connection = activeBuilding?.document?.connections.find(item => item.id === leg.feature)
  if (connection?.kind === 'door') return connection.measurement === 'measured' && connection.width != null
    ? 'Doorway · ' + connection.width + ' m clear' : 'Doorway ahead'
  const survey = mall.edges.find(edge =>
    (edge.from === leg.from && edge.to === leg.to) || (edge.from === leg.to && edge.to === leg.from))?.survey
  if (survey && 'door' in survey) {
    const opening = mall.rooms.find(room => room.id === survey.door)?.opening
    return opening ? 'Doorway · ' + opening.clearWidth + ' m clear' : 'Doorway ahead'
  }
  return null
}
