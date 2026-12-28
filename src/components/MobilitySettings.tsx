import { Accessibility, ChevronDown, Footprints, PersonStanding, RotateCcw, SlidersHorizontal, Zap, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { mall, type Profile } from '../simulation/mall'
import { limits, profiles, type HardConstraints, type Preferences, type Surface } from '../simulation/mobility'
import { useSimulator } from '../simulation/store'

const icons: Record<Profile, LucideIcon> = {
  wheelchair: Accessibility, powered: Zap, scooter: Accessibility, elderly: PersonStanding, crutches: PersonStanding, pedestrian: Footprints,
}
type NumericField = keyof typeof limits
const measurements: { field: NumericField; label: string; unit: string }[] = [
  { field: 'width', label: 'Equipment width', unit: 'm' },
  { field: 'length', label: 'Equipment length', unit: 'm' },
  { field: 'passage', label: 'Minimum passage clearance', unit: 'm' },
  { field: 'turning', label: 'Required turning space', unit: 'm' },
  { field: 'slope', label: 'Maximum ramp slope', unit: '%' },
  { field: 'step', label: 'Maximum step height', unit: 'm' },
]
const preferences: { field: keyof Preferences; label: string }[] = [
  { field: 'avoid_ramps', label: 'Prefer fewer ramps' },
  { field: 'avoid_manual_doors', label: 'Prefer automatic or open doors' },
  { field: 'avoid_turns', label: 'Prefer fewer turns' },
  { field: 'avoid_elevators', label: 'Prefer fewer elevator trips' },
]

function Measurement({ field, label, unit, value, change }: {
  field: NumericField; label: string; unit: string; value: number; change: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const { min, max, increment } = limits[field]
  return <label className="mobility-field">
    <span>{label} <small>({unit})</small></span>
    <input type="number" value={draft ?? value} min={min} max={max} step={increment}
      onFocus={() => setDraft(String(value))}
      onChange={event => {
        setDraft(event.target.value)
        const number = event.target.valueAsNumber
        if (number >= min && number <= max) change(number)
      }}
      onBlur={() => setDraft(null)} />
  </label>
}

export function MobilitySettings() {
  const { profile, mobility, edits, demoProfile, select, update, restore } = useSimulator(useShallow(state => ({
    profile: state.profile, mobility: state.mobility, edits: state.edits, demoProfile: state.demoProfile,
    select: state.select, update: state.updateProfile, restore: state.restoreProfile,
  })))
  const ActiveIcon = icons[profile]
  const hard = mobility.hard
  function setHard(updateTo: Partial<HardConstraints>) {
    update({ ...mobility, hard: { ...hard, ...updateTo } })
  }
  function surfaceChange(surface: Surface) {
    setHard({ surfaces: hard.surfaces.includes(surface) ? hard.surfaces.filter(value => value !== surface) : [...hard.surfaces, surface] })
  }

  return <div className="mobility-settings">
    <h3 className="field-label">Mobility profile</h3>
    <label className="profile-select">
      <span className="stop-icon start-icon"><ActiveIcon size={17} /></span>
      <select aria-label="Mobility profile" value={profile} onChange={event => select({ profile: event.target.value as Profile })}>
        {profiles.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
      </select>
      <ChevronDown size={14} />
    </label>
    <details className="mobility-disclosure">
      <summary><SlidersHorizontal size={15} /> Customize profile <ChevronDown size={14} /></summary>
      <p className="mobility-hint">{demoProfile ? 'Demo preset. Edits apply to this trip and save on this device.' : 'Functional measurements saved on this device.'}</p>
      <fieldset>
        <legend>Physical requirements</legend>
        <div className="mobility-grid">
          {measurements.map(item => <Measurement key={profile + item.field} {...item} value={hard[item.field]}
            change={value => setHard({ [item.field]: value })} />)}
        </div>
        <label className="mobility-field"><span>Door operation</span>
          <select value={hard.doors} onChange={event => setHard({ doors: event.target.value as HardConstraints['doors'] })}>
            <option value="any">Any modeled door</option><option value="automatic_or_open">Automatic or open only</option>
          </select>
        </label>
        <label className="mobility-check"><input type="checkbox" checked={hard.stairs} onChange={event => setHard({ stairs: event.target.checked })} />Can use stairs and escalators</label>
        <div className="mobility-subhead" id="surface-label">Compatible surfaces</div>
        <div className="mobility-checks" role="group" aria-labelledby="surface-label">
          {(Object.entries(mall.accessibility.surfaces) as [Surface, string][]).map(([id, label]) =>
            <label className="mobility-check" key={id}><input type="checkbox" checked={hard.surfaces.includes(id)} onChange={() => surfaceChange(id)} />{label}</label>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Routing preferences</legend>
        <p className="mobility-hint">These rank routes that already meet every physical requirement.</p>
        <div className="mobility-checks">
          {preferences.map(({ field, label }) => <label className="mobility-check" key={field}>
            <input type="checkbox" checked={mobility.preferences[field]} onChange={event =>
              update({ ...mobility, preferences: { ...mobility.preferences, [field]: event.target.checked } })} />{label}
          </label>)}
        </div>
      </fieldset>
      <button className="profile-reset" disabled={!edits[profile]} onClick={restore}><RotateCcw size={14} /> Restore preset</button>
    </details>
  </div>
}
