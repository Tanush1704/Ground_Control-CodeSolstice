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
}

export type Mobility = { preset: Profile; hard: HardConstraints; preferences: Preferences }
type Preset = { id: Profile; label: string; speed: number; eyeHeight: number; avatar: Avatar } & Pick<Mobility, 'hard' | 'preferences'>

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

const key = 'groundcontrol.mobility.v1'
export type ProfileEdits = Partial<Record<Profile, Mobility>>

export function configured(preset: Profile, edits: ProfileEdits = {}): Mobility {
  const { hard, preferences } = profileById[preset]
  return edits[preset] ?? { preset, hard, preferences }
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
      edits[preset.id] = { preset: preset.id, hard, preferences }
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
