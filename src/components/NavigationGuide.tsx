import { Armchair, ArrowDownUp, ArrowUp, CornerUpLeft, CornerUpRight, Flag, RotateCcw, TriangleAlert, Volume2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { hasCommunitySource } from '../simulation/community'
import { landmarkName, nextCheckpoint } from '../simulation/checkpoints'
import { accessibilityCue, floorName, nextInstruction } from '../simulation/guidance'
import { EvidenceBadge } from './EvidencePanel'
import { featureById, nodes } from '../simulation/mall'
import { edgeFixtures } from '../simulation/resilience'
import { motionFloor } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const icons = { rest: Armchair, lift: ArrowDownUp, ahead: ArrowUp, left: CornerUpLeft, right: CornerUpRight, flag: Flag, warning: TriangleAlert, turn: RotateCcw }

export function NavigationGuide({ first }: { first: boolean }) {
  const { end, destinationFloor, status, warning, floor, text, detail, icon, observation, fixture, checkpoint, constraint, community } = useSimulator(useShallow(state => {
    const floor = motionFloor(state.motion)
    const target = state.recoveryRest ?? state.end
    const destination = state.recoveryRest ? 'Rest stop' : nodes[target].label
    const destinationFloor = floorName(nodes[target].floor)
    const warning = state.error || state.notice
    const leg = state.motion.legs[state.motion.index]
    const fixture = (leg ? edgeFixtures(leg.edge).find(id => state.activeEvidenceSnapshot?.features[id]) : undefined)
      ?? state.routes?.exclusions?.find(item => state.status === 'blocked' && item.evidence_state)?.feature_id
    const record = fixture ? state.activeEvidenceSnapshot?.features[fixture] : undefined
    const observation = record?.state
    const community = fixture ? hasCommunitySource(state.activeEvidenceSnapshot, fixture) : false
    const active = first && state.status !== 'blocked' && !state.loading && !state.recoveryBusy && !state.error
    const next = active ? state.motion.legs[state.motion.index + 1] : undefined
    const constraint = active ? (leg && accessibilityCue(leg.edge)) || (next && accessibilityCue(next.edge)) : null
    const upcoming = active ? nextCheckpoint(state.motion) : null
    const checkpoint = upcoming ? landmarkName(upcoming.node) + ' · ' + upcoming.metres + ' m along route' : null
    const result = { fixture, observation, community, checkpoint, constraint, end: destination, destinationFloor, status: state.status, warning,
      floor: floor === null ? 'Between floors' : floorName(floor) }
    if (state.loading || state.recoveryBusy) return { ...result, icon: 'ahead' as const, text: 'Updating route', detail: 'Visitor holding position' }
    if (state.status === 'blocked' || state.error) return { ...result, icon: 'warning' as const, text: 'Visitor stopped', detail: state.error ? 'Routing is unavailable' : 'No accessible route available' }
    if (state.status === 'arrived') return { ...result, icon: 'flag' as const, text: 'Destination reached', detail: result.floor }
    return { ...result, ...nextInstruction(state.motion, target) }
  }))
  const Icon = icons[icon]
  const voiceAvailable = first && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
  function speak() {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance([text, detail, checkpoint, constraint].filter(Boolean).join('. '))
    utterance.lang = document.documentElement.lang || 'en'
    window.speechSynthesis.speak(utterance)
  }
  return (
    <>
      <div className="navigation-target">
        <Flag size={15} /><div><strong>{end} · {destinationFloor}</strong><span>{floor}</span></div>
      </div>
      <div className={'navigation-guide' + (first ? ' first-person' : '') + (icon === 'warning' ? ' warning' : '')}>
        <span className="navigation-direction"><Icon size={22} strokeWidth={2} /></span>
        <div><strong>{text}</strong><small>{status === 'paused' && icon !== 'warning' ? 'Paused · ' : ''}{detail}</small>
          {checkpoint && <small>{checkpoint}</small>}{constraint && <small>{constraint}</small>}
        </div>
        {voiceAvailable && <button className="speech-button" aria-label="Speak current instruction" title="Speak current instruction" onClick={speak}><Volume2 size={18} /></button>}
      </div>
      {fixture && observation && <div className="navigation-evidence"><EvidenceBadge state={observation} community={community} /> {featureById[fixture].label} · {community ? 'community' : 'simulated'}</div>}
      {warning && <div className="navigation-warning"><TriangleAlert size={15} /><span>{warning}</span></div>}
    </>
  )
}
