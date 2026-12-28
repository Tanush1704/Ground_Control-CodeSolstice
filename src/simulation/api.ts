import type { Changes, Profile, RoutePair } from './mall'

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
export type AnalysisResult = { baseline: Metrics; current: Metrics }

type Scenario = { start: string; profile: Profile; changes: Changes }

async function post<T>(resource: string, data: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/' + resource, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Could not reach the simulation server. Check that FastAPI is running and try again.')
  return response.json()
}

export const getRoutes = (data: Scenario & { end: string }, signal?: AbortSignal) => post<RoutePair>('routes', data, signal)
export const getAnalysis = (data: Scenario, signal?: AbortSignal) => post<AnalysisResult>('analysis', data, signal)
