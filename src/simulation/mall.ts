import { activeBuilding } from './building'
import data from '../../data/mall.json'
import type { MotionLeg } from './motion'
import type { EvidenceState, RouteEvidence } from './evidence'
import type { Assessment } from './resilience'

export { profiles } from './mobility'
export type { Profile } from './mobility'
export type Floor = 'all' | number
export type SceneFloor = Floor | 'building'
export type CameraMode = 'overview' | 'follow' | 'first'
export const showsFloor = (floor: SceneFloor, level: number) => typeof floor !== 'number' || floor === level
export type Position = [number, number, number]
export type MallNode = { id: string; floor: number; x: number; z: number; label?: string; wayfinding?: string; kind?: string; destination?: boolean; elevation?: number; turnClearance?: number }
export type Feature = { id: string; label: string; type: string; available: boolean }
export type Room = { id: string; floor: number; x: number; z: number; width: number; depth: number; door: number; entry?: string; theme: string; color: string; opening: { type: string; clearWidth: number; threshold: number } }
export type Leg = { from: string; to: string; distance: number; feature: string | null; elevator: string | null; stairs: boolean; walking_distance?: number; gate?: string | null; boarding?: string | null }
export type RestStop = { node: string; feature: string; index: number; seconds: number }
export type Route = { nodes: string[]; legs: Leg[]; distance: number; rests?: RestStop[]; duration_seconds?: number; rest_seconds?: number; evidence?: RouteEvidence }
export type Decision = { name: string; code: string; detail: string; feature_id?: string; evidence_state?: EvidenceState }
export type RoutePair = { conventional: Route | null; accessible: Route | null; explanation: string | null; exclusions?: Decision[]; resilience?: Assessment | null; recovery_prefix?: MotionLeg | null; uncertain_alternative?: Route | null }
export type Changes = Record<string, boolean>

export const isMall = !activeBuilding
export const mall = activeBuilding?.layout ?? data
export const nodes: Record<string, MallNode> = Object.fromEntries(mall.nodes.map(node => [node.id, node]))
export const destinations = mall.nodes.filter(node => node.destination) as MallNode[]
export const features: Feature[] = mall.features
export const featureById = Object.fromEntries(features.map(feature => [feature.id, feature]))
export const elevatorSeconds = mall.elevatorSeconds
export function duration(seconds: number) {
  const rounded = Math.round(seconds)
  const minutes = Math.floor(rounded / 60)
  const remainder = rounded % 60
  return minutes ? minutes + ' min' + (remainder ? ' ' + remainder + ' s' : '') : remainder + ' s'
}
export const defaultFeatures = Object.fromEntries(features.map(feature => [feature.id, feature.available]))
export const floorY = (level: number, floor: SceneFloor) => level * (mall.floorHeight + (floor === 'all' ? 2.05 : 0))
export const positionOf = (id: string, floor: SceneFloor, offset = 0.12): Position => {
  const node = nodes[id]
  return [node.x, floorY(node.floor, floor) + (node.elevation ?? 0) + offset, node.z]
}

export const lifts = Object.entries(mall.accessibility.lifts)
export const ramps = mall.accessibility.ramps
