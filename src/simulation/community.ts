import { evidenceChanges, type EvidenceSnapshot, type EvidenceState, type ScanDisruption, type ScanInput } from './evidence'
import type { Motion, PlaybackStatus } from './motion'
import { disruptionEffect, type Assessment } from './resilience'

export const reportTypes = {
  outage: 'Outage', closure: 'Closure', obstruction: 'Obstruction', operational: 'Reported operational',
} as const

export type ReportType = keyof typeof reportTypes
export type ReportDraft = {
  landmark_id: string; feature_id: string; observation_type: ReportType; source: string; valid_for_seconds: number
}
export type ReportInput = ReportDraft & { observed_at: string }
export type CommunityReport = ReportInput & { id: number; expires_at: string }
export type ReportSubmission = { report: CommunityReport; duplicate: boolean }
export type ReportPage = { reports: CommunityReport[]; next_before_id: number | null }

export const hasCommunitySource = (snapshot: EvidenceSnapshot | null, feature: string) =>
  snapshot?.features[feature]?.observations.some(item => item.source.startsWith('Saved report · ')) ?? false

export const communityEvidenceLabel = (state: EvidenceState) => state === 'verified' ? 'Reported operational' : null

export function scannerReport(landmark: string, feature: string, kind: ScanDisruption, input: ScanInput, minutes: number): ReportDraft {
  return {
    landmark_id: landmark, feature_id: feature, observation_type: kind === 'obstruction' ? 'obstruction' : 'closure',
    source: 'Visitor-confirmed scanner · ' + ({ camera: 'camera', upload: 'uploaded photo', sample: 'simulated sample' }[input]),
    valid_for_seconds: minutes * 60,
  }
}

export function communityRouteEffect(before: EvidenceSnapshot | null, after: EvidenceSnapshot | null,
                                     motion: Motion, status: PlaybackStatus, assessment: Assessment | null | undefined,
                                     offset: number, pending: boolean, canFollow: boolean) {
  const delta = evidenceChanges(before, after)
  if (!delta.changed.length || status === 'arrived') return 'none'
  if (pending || disruptionEffect(motion, delta.lost, assessment, offset) === 'primary') return 'replan'
  if (!canFollow) return delta.regained.length ? 'replan' : 'none'
  return disruptionEffect(motion, delta.changed, assessment, offset) !== 'none' || delta.regained.length
    ? 'fallbacks' : 'none'
}
