import type { RouteEvidence } from './evidence'
import { defaultFeatures, type Changes, type Leg, type Route } from './mall'
import { currentRest, handoff, legDistance, legWalking, rawProgress, type Motion } from './motion'

export type Strategy = 'shortest' | 'effort' | 'resilient' | 'balanced'
export const strategies: Record<Strategy, string> = {
  shortest: 'Shortest feasible route', effort: 'Lowest physical effort', resilient: 'Most resilient route', balanced: 'Balanced recommendation',
}

export type FailureCheck = {
  index: number
  node: string
  waypoint: string
  walking_since_rest: number
  recovery_distance: number | null
  recovery_evidence?: RouteEvidence | null
  additional_distance: number | null
  recovery_nodes: string[] | null
  recovery_features: string[]
  reason: string | null
}
export type Failure = { id: string; label: string; last_use: number; single_point: boolean; checks: FailureCheck[] }
export type Assessment = {
  strategy: Strategy
  rationale: string
  candidates: number
  extra_vs_shortest: number
  critical: number
  effort: number
  failures: Failure[]
}

export type Segment = { source: string; target: string; progress: number }
export type Disruption = { features: string[]; affectedLink?: [string, string]; original: Route; status: 'rerouted' | 'blocked'; additional: number | null }

export const edgeFixtures = (leg: Leg) =>
  [...new Set([leg.elevator, leg.feature, leg.gate, leg.boarding].filter((id): id is string => Boolean(id)))]

export function changedFixtures(before: Changes, after: Changes) {
  return Object.keys(defaultFeatures).filter(id => (before[id] ?? defaultFeatures[id]) !== (after[id] ?? defaultFeatures[id]))
}

export function segmentPosition(motion: Motion): Segment | undefined {
  const leg = motion.legs[motion.index]
  if (!leg || currentRest(motion)) return motion.strandedSegment
  const fraction = rawProgress(leg, motion.progress)
  if (fraction <= .00001 || fraction >= .99999) return
  return leg.to
    ? { source: leg.edge.from, target: leg.edge.to, progress: fraction }
    : { source: leg.edge.to, target: leg.edge.from, progress: 1 - fraction }
}

export function remainingDistance(motion: Motion) {
  return motion.legs.slice(motion.index)
    .reduce((sum, leg, index) => sum + legDistance(leg) * (index === 0 ? 1 - motion.progress : 1), 0)
}

export function disruptionEffect(motion: Motion, changed: string[], assessment: Assessment | null | undefined, offset: number) {
  const modified = new Set(changed)
  const primary = motion.legs.slice(motion.index).some(leg => edgeFixtures(leg.edge).some(id => modified.has(id))) ||
    motion.rests?.slice(motion.restIndex ?? 0).some(rest => modified.has(rest.feature))
  if (primary) return 'primary'
  const fallback = assessment?.failures.some(failure => failure.last_use + offset >= motion.index &&
    failure.checks.some(check => check.index + offset >= motion.index && check.recovery_features.some(id => modified.has(id))))
  return fallback ? 'fallback' : 'none'
}

export function remainingItinerary(motion: Motion, changes: Changes) {
  const { node, prefix } = handoff(motion, changes)
  const offset = motion.index + Number(Boolean(prefix))
  return {
    start: node,
    previous: prefix ? (prefix.to ? prefix.edge.from : prefix.edge.to) : motion.previous,
    walked: (motion.walked ?? 0) + (prefix ? legWalking(prefix) : 0),
    nodes: [node, ...motion.legs.slice(offset).map(leg => leg.to ? leg.edge.to : leg.edge.from)],
    rests: Object.fromEntries((motion.rests ?? []).slice(motion.restIndex ?? 0).map(stop => [stop.index - offset, stop.feature])),
    offset,
  }
}
