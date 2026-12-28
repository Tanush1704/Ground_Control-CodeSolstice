import data from '../../data/mall.json'

export type Profile = 'pedestrian' | 'wheelchair' | 'elderly'
export type Floor = 'all' | 0 | 1
export type SceneFloor = Floor | 'building'
export type CameraMode = 'overview' | 'follow' | 'first'
export const showsFloor = (floor: SceneFloor, level: number) => typeof floor !== 'number' || floor === level
export type Position = [number, number, number]
export type MallNode = { id: string; floor: number; x: number; z: number; label?: string; kind?: string; destination?: boolean }
export type Feature = { id: string; label: string; type: string; available: boolean }
export type Room = { id: string; floor: number; x: number; z: number; width: number; depth: number; door: number; entry?: string; theme: string; color: string }
export type Leg = { from: string; to: string; distance: number; feature: string | null; elevator: string | null; stairs: boolean }
export type Route = { nodes: string[]; legs: Leg[]; distance: number }
export type RoutePair = { conventional: Route | null; accessible: Route | null; explanation: string | null }
export type Changes = Record<string, boolean>

export const mall = data
export const nodes: Record<string, MallNode> = Object.fromEntries(data.nodes.map(node => [node.id, node]))
export const destinations = data.nodes.filter(node => node.destination) as MallNode[]
export const features: Feature[] = data.features
export const defaultFeatures = Object.fromEntries(features.map(feature => [feature.id, feature.available]))
export const floorY = (level: number, floor: SceneFloor) => level * (mall.floorHeight + (floor === 'all' ? 2.05 : 0))
export const positionOf = (id: string, floor: SceneFloor, offset = 0.12): Position => {
  const node = nodes[id]
  return [node.x, floorY(node.floor, floor) + offset, node.z]
}
export const profiles = [
  { id: 'wheelchair', label: 'Wheelchair user', speed: 2.6, eyeHeight: 1.12 },
  { id: 'pedestrian', label: 'Pedestrian', speed: 3.4, eyeHeight: 1.64 },
  { id: 'elderly', label: 'Older adult', speed: 2.2, eyeHeight: 1.53 },
] as const
