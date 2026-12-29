import data from '../../data/mobility-presets.json'

export type Profile = 'wheelchair' | 'powered' | 'scooter' | 'elderly' | 'crutches' | 'pedestrian'
export type Surface = 'tile' | 'rubber' | 'metal'
export type Avatar = 'wheelchair' | 'scooter' | 'elderly' | 'crutches' | 'pedestrian'

export type HardConstraints = {
  width: number
  length: number
  passage: number
  turning: number
  slope: number
  step: number
  stairs: boolean
  surfaces: Surface[]
  doors: 'any' | 'automatic_or_open'
}

export type Preferences = {
  avoid_ramps: boolean
  avoid_manual_doors: boolean
  avoid_turns: boolean
  avoid_elevators: boolean
  prefer_seating: boolean
}

export type Endurance = {
  max_distance: number | null
  speed: number
  rest_seconds: number
  rest_requirement: 'any_seat' | 'back_and_arms' | 'aid_space'
}
export type Mobility = { preset: Profile; hard: HardConstraints; preferences: Preferences; endurance: Endurance }
type Preset = Omit<Mobility, 'preset'> & { id: Profile; label: string; speed: number; eyeHeight: number; avatar: Avatar }

export const profiles = data as Preset[]
export const profileById = Object.fromEntries(profiles.map(item => [item.id, item])) as Record<Profile, Preset>

export const limits = {
  width: { min: .1, max: 3, increment: .01 },
  length: { min: .1, max: 4, increment: .01 },
  passage: { min: .1, max: 4, increment: .01 },
  turning: { min: .1, max: 5, increment: .01 },
  slope: { min: 0, max: 100, increment: .1 },
  step: { min: 0, max: 1, increment: .001 },
} as const

export const enduranceLimits = {
  max_distance: { min: 1, max: 5000, increment: 1 },
  speed: { min: .1, max: 4, increment: .05 },
  rest_seconds: { min: 1, max: 1800, increment: 1 },
} as const

const key = 'groundcontrol.judge.mobility.v1'
export type ProfileEdits = Partial<Record<Profile, Mobility>>

export function configured(preset: Profile, edits: ProfileEdits = {}): Mobility {
  const { hard, preferences, endurance } = profileById[preset]
  return edits[preset] ?? { preset, hard, preferences, endurance }
}

export function loadProfileEdits(): ProfileEdits {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    const edits: ProfileEdits = {}
    for (const preset of profiles) {
      const item = parsed?.[preset.id]
      if (!item || !item.hard || !item.preferences) continue
      const defaults = configured(preset.id)
      const hard = { ...defaults.hard }
      for (const field of Object.keys(limits) as (keyof typeof limits)[]) {
        const value = item.hard[field]
        if (typeof value === 'number' && value >= limits[field].min && value <= limits[field].max) hard[field] = value
      }
      if (Array.isArray(item.hard.surfaces)) {
        hard.surfaces = [...new Set<Surface>(item.hard.surfaces.filter((value: unknown): value is Surface =>
          value === 'tile' || value === 'rubber' || value === 'metal'))]
      }
      if (typeof item.hard.stairs === 'boolean') hard.stairs = item.hard.stairs
      if (item.hard.doors === 'any' || item.hard.doors === 'automatic_or_open') hard.doors = item.hard.doors
      const preferences = { ...defaults.preferences }
      for (const field of Object.keys(preferences) as (keyof Preferences)[]) {
        if (typeof item.preferences[field] === 'boolean') preferences[field] = item.preferences[field]
      }
      const endurance = { ...defaults.endurance }
      for (const field of Object.keys(enduranceLimits) as (keyof typeof enduranceLimits)[]) {
        const value = item.endurance?.[field]
        const { min, max } = enduranceLimits[field]
        if (typeof value === 'number' && value >= min && value <= max &&
          (field !== 'rest_seconds' || Number.isInteger(value))) endurance[field] = value
      }
      const requirement = item.endurance?.rest_requirement
      if (requirement === 'any_seat' || requirement === 'back_and_arms' || requirement === 'aid_space') {
        endurance.rest_requirement = requirement
      }
      edits[preset.id] = { preset: preset.id, hard, preferences, endurance }
    }
    return edits
  } catch {
    return {}
  }
}

export function saveProfileEdits(edits: ProfileEdits) {
  try {
    localStorage.setItem(key, JSON.stringify(edits))
  } catch {
    // Session state remains usable when browser storage is unavailable.
  }
}
