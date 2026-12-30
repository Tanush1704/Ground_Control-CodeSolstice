import { ArrowRight, Plus } from 'lucide-react'
import { profilePresentation } from './MobilityProfileEditor'
import type { SavedProfile } from './useAccountProfiles'
import './account-profiles.css'

function describe({ mobility }: SavedProfile) {
  const { preset, hard, endurance } = mobility
  if (endurance.max_distance !== null) {
    return `Travel limit ${endurance.max_distance} m between rests. Pace ${endurance.speed} m/s.`
  }
  switch (preset) {
    case 'wheelchair': return `${hard.stairs ? 'Stairs allowed.' : 'Step-free travel.'} ${hard.passage} m minimum passage.`
    case 'powered': return `Checks lift fit. ${hard.turning} m turning space.`
    case 'scooter': return `${hard.length} m scooter. ${hard.turning} m turning space.`
    case 'crutches': return `Pace ${endurance.speed} m/s. Checks compatible surfaces.`
    default: return `Pace ${endurance.speed} m/s. ${hard.passage} m minimum passage.`
  }
}

export function ProfileChooser({ profiles, busy, select, create }: {
  profiles: SavedProfile[]; busy: boolean; select: (id: number) => void; create: () => void
}) {
  return <main className="workspace profile-choice">
    <div className="profile-choice-heading">
      <h1 tabIndex={-1}>{profiles.length ? 'Choose a mobility profile' : 'Create a mobility profile'}</h1>
      <p>{profiles.length
        ? 'Use a ready-to-go profile or create your own. Starter settings are illustrative and editable.'
        : 'Add your functional requirements to plan a route that fits.'}</p>
    </div>
    {!!profiles.length && <ul className="profile-choice-grid" aria-label="Available mobility profiles">
      {profiles.map(profile => {
        const { icon: Icon } = profilePresentation(profile.mobility)
        return <li key={profile.id}>
          <button className="profile-card" disabled={busy} onClick={() => select(profile.id)}
            aria-label={`Use ${profile.name}`} aria-describedby={`profile-summary-${profile.id}`}>
            <span className="profile-card-icon"><Icon size={21} aria-hidden="true" /></span>
            <strong>{profile.name}</strong>
            <span className="profile-card-description" id={`profile-summary-${profile.id}`}>{describe(profile)}</span>
            <span className="profile-card-action">Use profile <ArrowRight size={16} aria-hidden="true" /></span>
          </button>
        </li>
      })}
      <li>
        <button className="profile-card custom-profile-card" aria-label="Create a custom profile" disabled={busy} onClick={create}>
          <span className="profile-card-icon"><Plus size={21} aria-hidden="true" /></span>
          <strong>Create a custom profile</strong>
          <span className="profile-card-description">Set your own dimensions, pace and rest requirements.</span>
        </button>
      </li>
    </ul>}
    {!profiles.length && <button className="demo-button create-profile" disabled={busy} onClick={create}>
      <Plus size={17} aria-hidden="true" /> Create a custom profile
    </button>}
  </main>
}
