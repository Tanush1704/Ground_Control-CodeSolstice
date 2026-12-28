import { activeBuilding } from './building'
import data from '../../data/checkpoints.json'
import { mall, nodes } from './mall'
import { exitNode, legDistance, type Motion } from './motion'
import { segmentPosition } from './resilience'

export const landmarks: Record<string, string> = activeBuilding?.landmarks ?? data
export const landmarkName = (id: string) => landmarks[id] ?? nodes[id].label ?? nodes[id].wayfinding ?? id.replaceAll('_', ' ')
export const landmarkLabel = (id: string) => landmarkName(id) + (activeBuilding ? ' · ' + mall.floors.find(floor => floor.id === nodes[id].floor)?.label : nodes[id].floor ? ' · Level 1' : ' · Ground')
export const adjacent = (id: string) => mall.edges.flatMap(edge => edge.from === id ? [edge.to] : edge.to === id ? [edge.from] : [])

export function atCheckpoint(motion: Motion, node: string) {
  return motion.node === node && !segmentPosition(motion)
}

export function nextCheckpoint(motion: Motion) {
  let distance = 0
  for (let index = motion.index; index < motion.legs.length; index++) {
    const leg = motion.legs[index]
    distance += legDistance(leg) * (index === motion.index ? 1 - motion.progress : 1)
    const node = exitNode(leg)
    if (landmarks[node]) return { node, metres: Math.ceil(distance) }
  }
  return null
}

export const recoveryReasons = {
  missed: 'I cannot find the next landmark',
  blocked: 'My path is blocked',
  elevator: 'The elevator is unavailable',
  rest: 'I need to rest',
  turn: 'I cannot complete this turn',
  unexpected: 'I am somewhere unexpected',
} as const
export type RecoveryReason = keyof typeof recoveryReasons
export type RecoverySelection = { reason: RecoveryReason; node: string; previous?: string; affected?: string; extraWalking?: number }
export type Reports = { links: [string, string][]; turns: [string, string, string][]; heading_unknown: boolean }
export type RecoveryOutcome = 'keep' | 'destination' | 'rest' | 'hold'
