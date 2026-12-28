import type { Mobility } from './mobility'
import type { Changes, RoutePair } from './mall'
import type { Assessment, Segment, Strategy } from './resilience'

export type FeatureImpact = {
  id: string
  label: string
  type: string
  available: boolean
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

export type Scenario = { start: string; profile: Mobility; changes: Changes }

type BenchmarkMetrics = {
  violations: number; recovery_m: number | null; additional_m: number | null; planning_ms: number
}
export type BenchmarkResult = {
  scenarios: string[]
  strategies: (BenchmarkMetrics & { id: string; label: string; recovered: number; stranded: number })[]
  runs: (BenchmarkMetrics & { scenario: string; strategy: string; recovered: boolean })[]
}
export async function getBenchmark(signal: AbortSignal): Promise<BenchmarkResult> {
  const response = await fetch(apiOrigin + '/api/benchmark', { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) })
  if (!response.ok) throw new Error('Benchmark unavailable')
  return response.json()
}

const apiOrigin = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')

async function post<T>(resource: string, data: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(apiOrigin + '/api/' + resource, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Could not reach the simulation server. Try again in a moment.')
  return response.json()
}

type JourneyRequest = Scenario & { end: string; previous?: string; walked?: number; strategy?: Strategy }
export const getRoutes = (data: JourneyRequest & { segment?: Segment }, signal?: AbortSignal) => post<RoutePair>('routes', data, signal)
export const getFallbacks = (data: JourneyRequest & { nodes: string[]; rests: Record<number, string> }, signal?: AbortSignal) =>
  post<Assessment | null>('fallbacks', data, signal)
export const getAnalysis = (data: Scenario, signal?: AbortSignal) => post<AnalysisResult>('analysis', data, signal)


export type HeatStatus = 'reachable' | 'limited' | 'unreachable' | 'unknown'
export type HeatmapResult = {
  nodes: Record<string, HeatStatus>
  links: { from: string; to: string; status: HeatStatus }[]
  endurance_active?: boolean
  criteria: { detour_metres: number; detour_percent: number }
}
export const getHeatmap = (data: Scenario, signal?: AbortSignal) => post<HeatmapResult>('heatmap', data, signal)

export type Comparison = { routes: RoutePair; analysis: AnalysisResult; heatmap: HeatmapResult }
export const getComparison = (data: Scenario & { end: string; alternative: Mobility; strategy: Strategy }, signal?: AbortSignal) =>
  post<[Comparison, Comparison]>('compare', data, signal)
