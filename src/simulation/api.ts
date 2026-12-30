import { apiOrigin, buildingHeaders } from './building'
import type { ReportInput, ReportPage, ReportSubmission } from './community'
import type { RecoveryOutcome, RecoveryReason, Reports } from './checkpoints'
import type { Mobility } from './mobility'
import type { Changes, RoutePair } from './mall'
import type { EvidenceInput, EvidenceSnapshot, EvidenceState } from './evidence'
import type { Assessment, Segment, Strategy } from './resilience'

export type FeatureImpact = {
  id: string
  label: string
  type: string
  available: boolean
  evidence_state?: EvidenceState
  lost: string[]
  detours: number
  average_detour: number
}
export type Metrics = {
  total: number
  reachable: number
  reachability: number
  average_distance: number | null
  additional_distance: number | null
  inaccessible: string[]
  critical_count: number
  impacts: FeatureImpact[]
}
export type AnalysisResult = {
  baseline: Metrics
  current: Metrics
  comparison: {
    reachability_change_pp: number
    relative_reachability_change: number | null
    average_distance_change: number | null
    shared_distance_change: number | null
    newly_accessible: string[]
    newly_inaccessible: string[]
  }
}

export type Scenario = { start: string; profile: Mobility; changes: Changes; evidence?: EvidenceInput; use_saved_reports?: boolean }

type BenchmarkMetrics = {
  violations: number; recovery_m: number | null; additional_m: number | null; planning_ms: number
}
export type BenchmarkResult = {
  scenarios: string[]
  strategies: (BenchmarkMetrics & { id: string; label: string; recovered: number; stranded: number })[]
  runs: (BenchmarkMetrics & { scenario: string; strategy: string; recovered: boolean })[]
}
const ANALYSIS_TIMEOUT_MS = 25_000

type EvidenceMetrics = {
  violations: number; planning_ms: number; replanning_ms: number | null
}
export type EvidenceBenchmarkResult = {
  scenarios: string[]
  strategies: (EvidenceMetrics & {
    id: string; label: string; verified: number; uncertain: number; recovered: number; stranded: number; unnecessary: number
  })[]
  runs: (EvidenceMetrics & { strategy: string; scenario: string; recovered: boolean; uncertain: boolean })[]
}

type CheckpointScore = {
  recovered: number; assisted_rest: number; stranded: number; wrong_origin: number; violations: number; unnecessary: number; ms: number
}
export type CheckpointBenchmarkResult = {
  scenarios: string[]
  strategies: (CheckpointScore & { id: string; label: string })[]
  runs: { id: string; scenario: string; recovered: boolean; assisted_rest: boolean; wrong_origin: boolean; violations: number }[]
  audit: { scenario: string; waypoint: string; outcome: RecoveryOutcome; message: string }[]
}
export const getCheckpointBenchmark = (signal: AbortSignal) => fetchBenchmark<CheckpointBenchmarkResult>('benchmark/checkpoints', signal)
export const getBenchmark = (signal: AbortSignal) => fetchBenchmark<BenchmarkResult>('benchmark', signal)
export const getEvidenceBenchmark = (signal: AbortSignal) => fetchBenchmark<EvidenceBenchmarkResult>('benchmark/evidence', signal)

async function fetchBenchmark<T>(resource: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(apiOrigin + '/api/' + resource, { credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(ANALYSIS_TIMEOUT_MS)]) })
  if (!response.ok) throw new Error('Benchmark unavailable')
  return response.json()
}

export class BuildingRevisionError extends Error {
  constructor() { super('The building has changed. Reload the building to continue.') }
}

export class SharedReportWriteDisabled extends Error {
  constructor() { super('Saving shared reports is disabled in this public demo.') }
}

async function post<T>(resource: string, data: object, signal?: AbortSignal, timeoutMs = 8_000): Promise<T> {
  const response = await fetch(apiOrigin + '/api/' + resource, {
    method: 'POST', credentials: 'omit',
    headers: { 'Content-Type': 'application/json', ...buildingHeaders() },
    body: JSON.stringify(data),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  })
  if (response.status === 409) throw new BuildingRevisionError()
  if (resource === 'reports' && response.status === 403) throw new SharedReportWriteDisabled()
  if (!response.ok) throw new Error('Could not reach the simulation server. Try again in a moment.')
  return response.json()
}

type JourneyRequest = Scenario & { end: string; previous?: string; walked?: number; strategy?: Strategy; reports?: Reports }
export const getRoutes = (data: JourneyRequest & { segment?: Segment }, signal?: AbortSignal) => post<RoutePair>('routes', data, signal)
export const getFallbacks = (data: JourneyRequest & { nodes: string[]; rests: Record<number, string> }, signal?: AbortSignal) =>
  post<Assessment | null>('fallbacks', data, signal)
export const getRecovery = (data: JourneyRequest & {
  reason: RecoveryReason; affected?: string; remaining?: string[]; rest_stops?: Record<number, string>
}, signal: AbortSignal) => post<{
  outcome: RecoveryOutcome; changes: Changes; reports: Reports; routes: RoutePair | null; rest_node: string | null; message: string
}>('recovery', data, signal, ANALYSIS_TIMEOUT_MS)
export const getEvidence = (input: EvidenceInput, signal?: AbortSignal, useSaved = false) =>
  post<EvidenceSnapshot>(useSaved ? 'evidence?use_saved_reports=true' : 'evidence', input, signal)
export type ReportEvaluation = {
  as_of: string; passed: number; false_clears: number; violations: number
  rows: {
    label: string; fixture: string; expected_state: EvidenceState; state: EvidenceState | null
    lift: string | null; matched: boolean; route_changed: boolean; duplicates: number; latency_ms: number
  }[]
}
export const getReportEvaluation = (signal: AbortSignal) => getReportData<ReportEvaluation>('reports/evaluation', signal)
export const getCommunityReports = (signal: AbortSignal) => getReportData<ReportPage>('reports?limit=12', signal)
export const getCommunityEvidence = (signal: AbortSignal) => getReportData<EvidenceSnapshot>('reports/evidence', signal)
export const saveCommunityReport = (input: ReportInput) => post<ReportSubmission>('reports', input)

async function getReportData<T>(resource: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(apiOrigin + '/api/' + resource, {
    cache: 'no-store', credentials: 'omit', headers: buildingHeaders(), signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  })
  if (response.status === 409) throw new BuildingRevisionError()
  if (!response.ok) throw new Error('Community reports unavailable')
  return response.json()
}

export const getAnalysis = (data: Scenario, signal?: AbortSignal) => post<AnalysisResult>('analysis', data, signal)


export type HeatStatus = 'reachable' | 'limited' | 'unreachable' | 'unknown'
export type HeatmapResult = {
  nodes: Record<string, HeatStatus>
  links: { from: string; to: string; status: HeatStatus }[]
  evidence_active?: boolean
  endurance_active?: boolean
  criteria: { detour_metres: number; detour_percent: number }
}
export const getHeatmap = (data: Scenario, signal?: AbortSignal) => post<HeatmapResult>('heatmap', data, signal)

export type Comparison = { routes: RoutePair; analysis: AnalysisResult; heatmap: HeatmapResult }
export const getComparison = (data: Scenario & { end: string; alternative: Mobility; strategy: Strategy }, signal?: AbortSignal) =>
  post<[Comparison, Comparison]>('compare', data, signal, ANALYSIS_TIMEOUT_MS)
