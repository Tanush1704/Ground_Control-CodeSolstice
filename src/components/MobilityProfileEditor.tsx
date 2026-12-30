import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Accessibility, Footprints, Move, PersonStanding, Ruler, SlidersHorizontal, Zap } from 'lucide-react'
import { enduranceLimits, limits, type Endurance, type HardConstraints, type Preferences, type Profile, type Surface } from '../simulation/mobility'
import type { AccountMobility } from './account-api'
import './mobility-profile-editor.css'

type MobilityType = Profile | 'custom'

const types = {
  wheelchair: { label: 'Manual wheelchair', icon: Accessibility },
  powered: { label: 'Powered wheelchair', icon: Zap },
  scooter: { label: 'Mobility scooter', icon: Accessibility },
  elderly: { label: 'Older adult or limited walking', icon: PersonStanding },
  crutches: { label: 'Crutches', icon: Footprints },
  pedestrian: { label: 'Standard pedestrian', icon: Footprints },
  custom: { label: 'Custom mobility profile', icon: SlidersHorizontal },
} satisfies Record<MobilityType, { label: string; icon: typeof Accessibility }>

const surfaces: Record<Surface, string> = { tile: 'Tile', rubber: 'Rubber', metal: 'Metal' }
const seating: Record<Endurance['rest_requirement'], string> = {
  any_seat: 'Any seat', back_and_arms: 'Backrest and armrests', aid_space: 'Clear space for a mobility aid',
}
const preferences: Record<keyof Preferences, string> = {
  prefer_seating: 'Prefer routes with seating', avoid_ramps: 'Prefer fewer ramps',
  avoid_manual_doors: 'Prefer automatic or open doors', avoid_turns: 'Prefer fewer turns',
  avoid_elevators: 'Prefer fewer elevator trips',
}

const stages = ['Mobility type', 'Physical requirements', 'Pace and preferences', 'Review your profile']
const hardFields = ['width', 'length', 'passage', 'turning', 'slope', 'step'] as const
const enduranceFields = ['speed', 'max_distance', 'rest_seconds'] as const
const numericFields = [...hardFields, ...enduranceFields] as const
type NumericField = typeof numericFields[number]
type Measurements = Record<NumericField, string>

export function profilePresentation(value: AccountMobility) {
  return types[value.custom ? 'custom' : value.preset]
}

function initialMeasurements(value: AccountMobility | null): Measurements {
  const source = { ...value?.hard, ...value?.endurance }
  return Object.fromEntries(numericFields.map(field => [field, String(source[field] ?? '')])) as Measurements
}

export function MobilityProfileEditor({ current, cancel, save, busy }: {
  current: AccountMobility | null
  cancel: () => void
  save: (profile: AccountMobility, name?: string) => Promise<void>
  busy: boolean
}) {
  const [stage, setStage] = useState(0)
  const [name, setName] = useState('')
  const [type, setType] = useState<MobilityType | ''>(current?.custom ? 'custom' : current?.preset ?? '')
  const [values, setValues] = useState(() => initialMeasurements(current))
  const [stairs, setStairs] = useState(current ? String(current.hard.stairs) : '')
  const [doors, setDoors] = useState<HardConstraints['doors'] | ''>(current?.hard.doors ?? '')
  const [compatible, setCompatible] = useState<Surface[]>(current?.hard.surfaces ?? [])
  const [noSurfaces, setNoSurfaces] = useState(current?.hard.surfaces.length === 0)
  const [distanceLimit, setDistanceLimit] = useState(current ? (current.endurance.max_distance === null ? 'none' : 'limited') : '')
  const [rest, setRest] = useState<Endurance['rest_requirement'] | ''>(current?.endurance.rest_requirement ?? '')
  const [selected, setSelected] = useState<Partial<Preferences>>(current?.preferences ?? {})
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const device = type === 'wheelchair' || type === 'powered' || type === 'scooter' || type === 'crutches'
  const limited = distanceLimit === 'limited'
  const seatingRelevant = limited || selected.prefer_seating === true

  useEffect(() => {
    heading.current?.focus()
  }, [stage])

  const labels = {
    width: device ? 'Equipment width' : 'Width of space you occupy',
    length: device ? 'Equipment length' : 'Length of space you occupy',
    passage: 'Minimum doorway and passage width',
    turning: 'Required turning diameter',
    slope: 'Maximum ramp slope',
    step: 'Maximum step or threshold height',
    speed: device || type === 'custom' ? 'Travel pace' : 'Walking pace',
    max_distance: device || type === 'custom' ? 'Maximum continuous travel distance' : 'Maximum continuous walking distance',
    rest_seconds: 'Preferred rest duration',
  } satisfies Record<NumericField, string>

  function numberInput(field: NumericField, unit: string, help?: string) {
    const { min, max } = { ...limits, ...enduranceLimits }[field]
    return <label key={field} className="profile-input">
      <span>{labels[field]} <small>({unit})</small></span>
      <input type="number" min={hardFields.includes(field as typeof hardFields[number]) ? 0 : min} max={max}
        step={field === 'rest_seconds' ? 1 : 'any'} required value={values[field]}
        aria-describedby={help ? 'profile-help-' + field : undefined}
        onChange={event => setValues({ ...values, [field]: event.target.value })} />
      {help && <small id={'profile-help-' + field}>{help}</small>}
    </label>
  }

  function move(next: number) {
    setError('')
    setStage(next)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (stage === 1) {
      if (hardFields.slice(0, 4).some(field => Number(values[field]) <= 0)) {
        setError('Enter a value greater than zero for width, length, passage width and turning diameter.')
        return
      }
      if (!compatible.length && !noSurfaces) {
        setError('Select the surfaces you can use, or choose “None of these surfaces”.')
        return
      }
    }
    if (stage < 3) {
      move(stage + 1)
      return
    }
    const fields = Object.fromEntries(hardFields.map(field => [field, Number(values[field])])) as Pick<HardConstraints, typeof hardFields[number]>
    const choices = Object.fromEntries(Object.keys(preferences).map(field => [field, selected[field as keyof Preferences] ?? false])) as Preferences
    if (!type || !doors || !stairs || !distanceLimit || (seatingRelevant && !rest)) return
    const payload: AccountMobility = {
      preset: type === 'custom' ? 'pedestrian' : type,
      ...(type === 'custom' ? { custom: true } : {}),
      hard: { ...fields, stairs: stairs === 'true', surfaces: compatible, doors },
      preferences: choices,
      endurance: {
        speed: Number(values.speed),
        max_distance: limited ? Number(values.max_distance) : null,
        rest_requirement: rest || 'any_seat',
        rest_seconds: limited ? Number(values.rest_seconds) : current?.endurance.rest_seconds ?? 30,
      },
    }
    if (!current && !name.trim()) {
      setError('Enter a profile name.')
      return
    }
    void save(payload, current ? undefined : name.trim())
  }

  return <form className="profile-editor" onSubmit={submit} aria-busy={busy}>
    <div className="profile-editor-progress">Step {stage + 1} of {stages.length}</div>
    <h3 ref={heading} tabIndex={-1}>{stages[stage]}</h3>
    {stage === 0 && <fieldset className="profile-type-options" aria-label="Choose your mobility type">
      {Object.entries(types).map(([id, { label, icon: Icon }]) =>
        <label key={id}>
          <input type="radio" required name="account-mobility-type" value={id} checked={type === id}
            onChange={() => setType(id as MobilityType)} />
          <Icon size={19} aria-hidden="true" /> <span>{label}</span>
        </label>)}
    </fieldset>}
    {stage === 1 && <>
      <p>Routes must meet these requirements. Use measurements you know and recheck them if your equipment changes. You can return later if you need to measure.</p>
      <div className="profile-measure-legend">
        <span><Ruler size={18} aria-hidden="true" /> Measure the widest point</span>
        <span><Move size={18} aria-hidden="true" /> Measure a full turn</span>
      </div>
      <div className="profile-fields">
        {numberInput('width', 'm', 'Include any aid or equipment you use.')}
        {numberInput('length', 'm', 'Measure front to back, including your equipment.')}
        {numberInput('passage', 'm', 'Include room to pass through comfortably.')}
        {numberInput('turning', 'm', 'The clear space you need to turn all the way around.')}
        {numberInput('slope', '%', 'A rise of 5 cm over 1 m is a 5% slope. Enter 0 for level paths only.')}
        {numberInput('step', 'm', 'Enter 0 if you need a flush surface.')}
        <label className="profile-input"><span>Stairs and escalators</span>
          <select required value={stairs} onChange={event => setStairs(event.target.value)}>
            <option value="">Choose an option</option><option value="false">Avoid all stairs and escalators</option>
            <option value="true">I can use stairs and escalators</option>
          </select>
        </label>
        <label className="profile-input"><span>Door operation</span>
          <select required value={doors} onChange={event => setDoors(event.target.value as typeof doors)}>
            <option value="">Choose an option</option><option value="any">Any modeled door</option>
            <option value="automatic_or_open">Automatic or open only</option>
          </select>
        </label>
      </div>
      <fieldset className="profile-checks"><legend>Compatible surfaces</legend>
        {Object.entries(surfaces).map(([id, label]) =>
          <label key={id}><input type="checkbox" checked={compatible.includes(id as Surface)}
            onChange={event => {
              setNoSurfaces(false)
              setCompatible(event.target.checked ? [...compatible, id as Surface] : compatible.filter(item => item !== id))
              setError('')
            }} />{label}</label>)}
        <label><input type="checkbox" checked={noSurfaces} onChange={event => {
          setNoSurfaces(event.target.checked)
          if (event.target.checked) setCompatible([])
          setError('')
        }} />None of these surfaces</label>
      </fieldset>
    </>}
    {stage === 2 && <>
      <div className="profile-fields">
        {numberInput('speed', 'm/s', 'For example, 10 metres in 20 seconds is 0.5 m/s.')}
        <label className="profile-input"><span>Distance between rests</span>
          <select required value={distanceLimit} onChange={event => setDistanceLimit(event.target.value)}>
            <option value="">Choose an option</option><option value="limited">Apply a continuous distance limit</option>
            <option value="none">Skip the distance limit</option>
          </select>
          <small>Choose a limit if you need the route to plan breaks.</small>
        </label>
        {limited && numberInput('max_distance', 'm')}
        {limited && numberInput('rest_seconds', 's')}
        {seatingRelevant && <label className="profile-input"><span>Resting requirements</span>
          <select required value={rest} onChange={event => setRest(event.target.value as typeof rest)}>
            <option value="">Choose an option</option>
            {Object.entries(seating).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select>
        </label>}
      </div>
      <fieldset className="profile-checks"><legend>Routing preferences (optional)</legend>
        <p>These rank routes that meet your physical requirements.</p>
        {Object.entries(preferences).map(([id, label]) =>
          <label key={id}><input type="checkbox" checked={selected[id as keyof Preferences] ?? false}
            onChange={event => setSelected({ ...selected, [id]: event.target.checked })} />{label}</label>)}
      </fieldset>
    </>}
    {stage === 3 && <div className="profile-review">
      <p>{type && types[type].label}</p>
      <h4>Physical requirements</h4>
      <dl>
        {hardFields.map(field => <div key={field}><dt>{labels[field]}</dt><dd>{values[field]} {field === 'slope' ? '%' : 'm'}</dd></div>)}
        <div><dt>Stairs and escalators</dt><dd>{stairs === 'true' ? 'Can use' : 'Avoid'}</dd></div>
        <div><dt>Door operation</dt><dd>{doors === 'any' ? 'Any modeled door' : 'Automatic or open only'}</dd></div>
        <div><dt>Compatible surfaces</dt><dd>{compatible.map(id => surfaces[id]).join(', ') || 'None'}</dd></div>
      </dl>
      <h4>Pace and rest</h4>
      <dl>
        <div><dt>{labels.speed}</dt><dd>{values.speed} m/s</dd></div>
        <div><dt>{labels.max_distance}</dt><dd>{limited ? values.max_distance + ' m' : 'Skipped'}</dd></div>
        {limited && <div><dt>{labels.rest_seconds}</dt><dd>{values.rest_seconds} s</dd></div>}
        {seatingRelevant && rest && <div><dt>Resting requirements</dt><dd>{seating[rest]}</dd></div>}
      </dl>
      <h4>Routing preferences</h4>
      <p>{Object.entries(preferences).filter(([id]) => selected[id as keyof Preferences]).map(([, label]) => label).join(' · ') || 'None selected'}</p>
    </div>}
    {stage === 3 && !current && <label className="profile-input">
      <span>Profile name</span>
      <input value={name} maxLength={60} required onChange={event => setName(event.target.value)} />
    </label>}
    {error && <p className="account-message" role="alert">{error}</p>}
    <div className="account-actions">
      <button className="primary-button" type="submit" disabled={busy}>{stage === 3 ? busy ? 'Saving…' : 'Save mobility profile' : 'Continue'}</button>
      {stage > 0 && <button className="account-secondary" type="button" disabled={busy} onClick={() => move(stage - 1)}>Back</button>}
      <button className="account-secondary" type="button" disabled={busy} onClick={cancel}>{current ? 'Cancel editing' : 'Cancel creation'}</button>
    </div>
  </form>
}
