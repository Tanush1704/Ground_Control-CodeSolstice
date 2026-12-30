import { isGuestSearch } from './guestMode'
import type layout from '../../data/mall.json'
import type { Observation } from './evidence'

export type Measurement = 'measured' | 'estimated' | 'unknown'
export type ReferencePlan = { image: string; pixel_width: number; pixel_height: number; metres_per_pixel: number | null; source: string }
export type BuildingFloor = { id: number; label: string; plan?: ReferencePlan | null }
export type BuildingNode = {
  id: string; label: string; floor: number; x: number; z: number; elevation?: number
  kind: 'entrance' | 'junction' | 'destination' | 'rest' | 'lift'; measurement: Measurement
  turn_clearance?: number | null; seat_back?: boolean; seat_arms?: boolean; aid_space?: number | null
}
export type Connection = {
  id: string; source: string; target: string; label: string
  kind: 'corridor' | 'door' | 'elevator' | 'ramp' | 'stairs'; available: boolean; measurement: Measurement
  width?: number | null; threshold?: number | null; surface?: 'tile' | 'metal' | 'rubber' | null
  door_type?: 'open' | 'automatic' | 'manual' | null; cabin_width?: number | null; cabin_depth?: number | null; steps?: number | null
}
export type BuildingRoom = { id: string; label: string; floor: number; x: number; z: number; width: number; depth: number }
export type BuildingDocument = {
  schema_version: 1; name: string; provenance: string; width: number; depth: number; floor_height: number
  floors: BuildingFloor[]; nodes: BuildingNode[]; connections: Connection[]; rooms?: BuildingRoom[]; evidence?: Observation[]
}
export type BuildingSummary = { id: string; name: string; editable: boolean }
export type BuildingRecord = {
  id: string; revision: number | null; layout: typeof layout; landmarks: Record<string, string>
  report_landmarks: Record<string, string[]>; warnings: string[]; document: BuildingDocument | null
}

export const guestMode = typeof window !== 'undefined' && isGuestSearch(window.location.search)

export let activeBuilding: BuildingRecord | null = null
export const apiOrigin = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')
export const buildingId = () => activeBuilding?.id ?? 'mall'
export const buildingHeaders = (): Record<string, string> => ({
  // Keep the existing server report namespace for legacy and current guest links.
  ...(guestMode ? { 'X-GroundControl-Mode': 'judge' } : {}),
  ...(activeBuilding ? { 'X-GroundControl-Building': activeBuilding.id } : {}),
  ...(activeBuilding?.revision != null ? { 'X-GroundControl-Building-Revision': String(activeBuilding.revision) } : {}),
})

async function request<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch(apiOrigin + '/api/buildings' + path, {
    method, credentials: 'omit', signal: AbortSignal.timeout(12000),
    ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  })
  if (!response.ok) {
    const { detail } = await response.json().catch(() => ({}))
    const message = Array.isArray(detail) ? detail.slice(0, 4).map(item => item.msg).join(' ') : detail
    throw new Error(message || 'Building service is unavailable.')
  }
  return response.json()
}

export const getBuildings = () => request<BuildingSummary[]>('')
export const getBuilding = (id: string) => request<BuildingRecord>('/' + encodeURIComponent(id))
export const importBuilding = (document: unknown) => request<{ id: string; revision: number; warnings: string[] }>('', 'POST', document)
export const updateBuilding = (id: string, revision: number, document: BuildingDocument) =>
  request<{ id: string; revision: number; warnings: string[] }>('/' + encodeURIComponent(id), 'PUT', { revision, document })

export async function loadBuilding(id: string) {
  activeBuilding = id === 'mall' ? null : await getBuilding(id)
}
export function buildingUrl(id: string) {
  const url = new URL(window.location.href)
  url.searchParams.delete('building')
  url.searchParams.delete('editor')
  if (id !== buildingId()) url.searchParams.delete('walkthrough')
  url.hash = ''
  if (id !== 'mall') url.searchParams.set('building', id)
  return url
}
export const switchBuilding = (id: string) => window.location.assign(buildingUrl(id))

export function exportBuilding(document: BuildingDocument) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = document.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
