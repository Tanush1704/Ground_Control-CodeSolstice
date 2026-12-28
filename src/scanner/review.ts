import { activeBuilding } from '../simulation/building'
import mapping from '../../data/scanner-landmarks.json'
import { addEvidence, type EvidenceInput, type ScanDisruption, type ScanInput } from '../simulation/evidence'

export const scannerLandmarks: Record<string, string[]> = activeBuilding?.report_landmarks ?? mapping

const rules = [
  ['Out of service', /\bout of service\b/],
  ['Elevator closed', /\b(?:elevator|lift) (?:is )?closed\b/],
  ['Under maintenance', /\bunder maintenance\b/],
  ['Entrance closed', /\bentrance (?:is )?closed\b/],
  ['Temporary obstruction', /\btemporary obstruction\b/],
] as const
export type Notice = typeof rules[number][0]

export function detectNotice(text: string): Notice | null {
  const normalized = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  // Negated, future and conditional notices need a visitor to establish what applies now.
  if (/\b(?:no longer|not|tomorrow|scheduled|will be|if|previously|yesterday|reopened)\b/.test(normalized)) return null
  const found = rules.filter(([, pattern]) => pattern.test(normalized))
  return found.length === 1 ? found[0][0] : null
}

export const objectLabels = ['chair', 'bench', 'couch', 'suitcase', 'backpack', 'potted plant'] as const
export type ObjectLabel = typeof objectLabels[number]
export const objectThreshold = .35

export type ReviewedScan = {
  landmark: string; feature: string; kind: ScanDisruption; input: ScanInput; minutes: number; confirmed: boolean
}

export function reviewedEvidence(input: EvidenceInput | null, reviewed: ReviewedScan, now: string): EvidenceInput | null {
  const { landmark, feature, kind, input: origin, minutes, confirmed } = reviewed
  if (!confirmed || !scannerLandmarks[landmark]?.includes(feature) || ![5, 15, 30].includes(minutes)) return null
  const base = input ?? { as_of: now, monitored: [], observations: [] }
  if (base.observations.length >= 200) return null
  return addEvidence(base, {
    feature_id: feature,
    available: false,
    source: 'Simulated visitor-confirmed scanner report',
    observed_at: base.as_of,
    valid_for_seconds: minutes * 60,
    scanner: { landmark_id: landmark, input: origin, kind },
  })
}
