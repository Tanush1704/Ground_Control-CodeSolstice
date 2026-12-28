import { Accessibility, ChevronDown, Footprints, PersonStanding, RotateCcw, SlidersHorizontal, Zap, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { mall, type Profile } from '../simulation/mall'
import { enduranceLimits, limits, profiles, type Endurance, type HardConstraints, type Preferences, type Surface } from '../simulation/mobility'
import { useSimulator } from '../simulation/store'

const icons: Record<Profile, LucideIcon> = {
  wheelchair: Accessibility, powered: Zap, scooter: Accessibility, elderly: PersonStanding, crutches: PersonStanding, pedestrian: Footprints,
}
const numericLimits = { ...limits, ...enduranceLimits }
type NumericField = keyof typeof numericLimits
const measurements: { field: keyof typeof limits; label: string; unit: string }[] = [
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
  { field: 'prefer_seating', label: 'Prefer routes with seating' },
]

function Measurement({ field, label, unit, value, change }: {
  field: NumericField; label: string; unit: string; value: number; change: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const { min, max, increment } = numericLimits[field]
  return <label className="mobility-field">
    <span>{label} <small>({unit})</small></span>
    <input type="number" value={draft ?? value} min={min} max={max} step={increment}
      onFocus={() => setDraft(String(value))}
      onChange={event => {
        setDraft(event.target.value)
        const number = event.target.valueAsNumber
        if (number >= min && number <= max && (field !== 'rest_seconds' || Number.isInteger(number))) change(number)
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
  const { hard, endurance } = mobility
  function setEndurance(fields: Partial<Endurance>) {
    update({ ...mobility, endurance: { ...endurance, ...fields } })
  }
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
        <legend>Walking and rest</legend>
        <label className="mobility-check">
          <input type="checkbox" checked={endurance.max_distance !== null}
            onChange={event => setEndurance({ max_distance: event.target.checked ? 25 : null })} />
          Limit continuous walking distance
        </label>
        <div className="mobility-grid">
          {endurance.max_distance !== null &&
            <Measurement key={profile + 'limit'} field="max_distance" label="Maximum continuous walking distance" unit="m"
              value={endurance.max_distance} change={value => setEndurance({ max_distance: value })} />}
          <Measurement key={profile + 'walking-speed'} field="speed" label="Walking speed" unit="m/s"
            value={endurance.speed} change={value => setEndurance({ speed: value })} />
          <Measurement key={profile + 'rest-duration'} field="rest_seconds" label="Estimated rest duration" unit="s"
            value={endurance.rest_seconds} change={value => setEndurance({ rest_seconds: value })} />
        </div>
        <label className="mobility-field"><span>Resting requirements</span>
          <select aria-label="Resting requirements" value={endurance.rest_requirement} onChange={event =>
            setEndurance({ rest_requirement: event.target.value as Endurance['rest_requirement'] })}>
            <option value="any_seat">Any seat</option>
            <option value="back_and_arms">Backrest and armrests</option>
            <option value="aid_space">Clear space for a mobility aid</option>
          </select>
        </label>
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
