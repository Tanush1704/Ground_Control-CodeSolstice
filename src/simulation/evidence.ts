export type EvidenceState = 'verified' | 'stale' | 'unavailable' | 'unknown' | 'conflicting'

export const evidenceLabels: Record<EvidenceState, string> = {
  verified: 'Verified', stale: 'Stale', unavailable: 'Unavailable', unknown: 'Unknown', conflicting: 'Conflicting',
}

export type ScanInput = 'camera' | 'upload' | 'sample'
export type ScanDisruption = 'notice' | 'obstruction'

export type Observation = {
  feature_id: string
  available: boolean
  observed_at: string
  source: string
  valid_for_seconds: number
  uncertainty_metres?: number
  scanner?: { landmark_id: string; input: ScanInput; kind: ScanDisruption }
}

export type EvidenceInput = { as_of: string; monitored: string[]; observations: Observation[] }
export type FeatureEvidence = { state: EvidenceState; observations: Observation[]; recheck_at?: string | null }
export type EvidenceSnapshot = { as_of: string; features: Record<string, FeatureEvidence> }
export type RouteEvidence = { status: 'verified' | 'uncertain' | 'simulation'; features: Record<string, EvidenceState>; freshness_cost: number }

export const demoTime = '2026-12-18T12:00:00.000Z'

export function advanceEvidence(input: EvidenceInput, minutes: number): EvidenceInput {
  return { ...input, as_of: new Date(Date.parse(input.as_of) + minutes * 60_000).toISOString() }
}

export function addEvidence(input: EvidenceInput, observation: Observation): EvidenceInput {
  return {
    ...input,
    monitored: [...new Set([...input.monitored, observation.feature_id])],
    observations: [...input.observations, observation],
  }
}

export function nextEvidenceExpiry(...snapshots: (EvidenceSnapshot | null)[]) {
  let next = Infinity
  for (const snapshot of snapshots) {
    for (const record of Object.values(snapshot?.features ?? {})) {
      if (record.recheck_at) next = Math.min(next, Date.parse(record.recheck_at))
    }
  }
  return next
}

export function expireEvidence(snapshot: EvidenceSnapshot | null, now: number): EvidenceSnapshot | null {
  if (!snapshot) return null
  const expired = Object.entries(snapshot.features).filter(([, record]) =>
    record.recheck_at && Date.parse(record.recheck_at) <= now)
  if (!expired.length) return snapshot
  const features = { ...snapshot.features }
  for (const [id, record] of expired) {
    // Only the server can resolve overlapping observations or restore availability.
    features[id] = { ...record, state: 'stale', recheck_at: null }
  }
  return { ...snapshot, features }
}

export function evidenceChanges(before: EvidenceSnapshot | null, after: EvidenceSnapshot | null) {
  const previous = before?.features ?? {}
  const current = after?.features ?? {}
  const ids = [...new Set([...Object.keys(previous), ...Object.keys(current)])]
  const changed = ids.filter(id => previous[id]?.state !== current[id]?.state)
  const regained = changed.filter(id => previous[id] && previous[id].state !== 'verified' &&
    (current[id] === undefined || current[id].state === 'verified'))
  return {
    changed, regained,
    lost: changed.filter(id => (previous[id] === undefined || previous[id].state === 'verified') &&
      current[id] !== undefined && current[id].state !== 'verified'),
    revised: ids.some(id => JSON.stringify(previous[id]) !== JSON.stringify(current[id])),
  }
}

export function exampleEvidence(): EvidenceInput {
  const report = (feature_id: string, available: boolean, age: number, source: string, valid_for_seconds = 3600): Observation => ({
    feature_id, available, observed_at: new Date(Date.parse(demoTime) - age * 60_000).toISOString(),
    source, valid_for_seconds,
  })
  return {
    as_of: demoTime,
    monitored: ['west_lift', 'east_lift', 'west_corridor', 'washroom_ramp', 'west_bench'],
    observations: [
      report('west_lift', true, 120, 'Simulated maintenance log'),
      { ...report('east_lift', true, 3, 'Simulated inspection'), uncertainty_metres: .03 },
      report('west_corridor', true, 5, 'Simulated floor team'),
      report('west_corridor', false, 3, 'Simulated facilities desk'),
      report('washroom_ramp', false, 7, 'Simulated facilities desk'),
    ],
  }
}
