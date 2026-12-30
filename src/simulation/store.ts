import { create } from 'zustand'
import { BuildingRevisionError, getCommunityEvidence, getCommunityReports, getEvidence, getFallbacks, getRecovery, getRoutes } from './api'
import { defaultFeatures, elevatorSeconds, features, mall, type Changes, type Profile, type Route, type RoutePair } from './mall'
import { atCheckpoint, landmarks, type RecoverySelection, type Reports } from './checkpoints'
import { activeBuilding } from './building'
import { communityRouteEffect, type CommunityReport } from './community'
import { evidenceChanges, expireEvidence, nextEvidenceExpiry, type EvidenceInput, type EvidenceSnapshot } from './evidence'
import { configured, loadProfileEdits, profileById, saveProfileEdits, type Mobility, type ProfileEdits } from './mobility'
import { advance, atNode, currentRest, legDistance, legWalking, plannedStatus, restProgress, type Motion, type MotionLeg, type PlaybackStatus } from './motion'

import {
  changedFixtures, disruptionEffect, remainingDistance, remainingItinerary, segmentPosition,
  type Disruption, type Segment, type Strategy,
} from './resilience'

type Request = {
  node: string; previous?: string; walked?: number; segment?: Segment; status: PlaybackStatus; event: string | null
  incident?: { features: string[]; original: Route; distance: number }
}
type Simulator = {
  start: string
  personal: boolean
  confirmed: string | null
  confirmationCurrent: boolean
  reports: Reports
  recoveryRest: string | null
  recoveryHold: boolean
  recoveryBusy: boolean
  recoveryMessage: string | null
  pause: () => void
  recover: (selection: RecoverySelection) => Promise<boolean>
  end: string
  profile: Profile
  mobility: Mobility
  edits: ProfileEdits
  demoProfile: boolean
  enduranceDemoProfile: Mobility | null
  changes: Changes
  evidence: EvidenceInput | null
  evidenceSnapshot: EvidenceSnapshot | null
  activeEvidenceSnapshot: EvidenceSnapshot | null
  communitySnapshot: EvidenceSnapshot | null
  communityReports: CommunityReport[]
  communityError: boolean
  communityBusy: boolean
  useSavedReports: boolean
  setSavedReports: (enabled: boolean) => Promise<boolean>
  refreshCommunity: () => Promise<void>
  expireLiveEvidence: () => void
  selectedCommunity: string | null
  selectCommunity: (id: string | null) => void
  evidenceVersion: number
  evidenceBusy: boolean
  evidenceError: string | null
  selectedEvidence: string | null
  selectEvidence: (id: string) => void
  setEvidence: (input: EvidenceInput | null, message: string, restart?: boolean) => Promise<boolean>
  routes: RoutePair | null
  loading: boolean
  error: string | null
  notice: string | null
  approachDistance: number
  approachSeconds: number
  strategy: Strategy
  disruption: Disruption | null
  assessmentOffset: number
  preview: { nodes: string[]; label: string } | null
  setStrategy: (strategy: Strategy) => void
  setPreview: (preview: Simulator['preview']) => void
  status: PlaybackStatus
  speed: number
  motion: Motion
  select: (settings: Partial<Pick<Simulator, 'start' | 'end' | 'profile'>>) => void
  beginPersonal: (mobility: Mobility) => void
  revisePersonal: (mobility: Mobility) => void
  disposePersonal: () => void
  scenario: () => void
  enduranceScenario: () => void
  resilienceScenario: () => void
  updateProfile: (profile: Mobility) => void
  restoreProfile: () => void
  activateProfile: (profile: Profile, play?: boolean) => void
  toggle: (feature: string) => void
  setInfrastructure: (changes: Changes, event: string) => void
  retry: () => void
  reset: () => void
  play: () => void
  setSpeed: (speed: number) => void
  tick: (delta: number) => void
}

const hasSurvey = Boolean(activeBuilding?.document?.evidence?.length)
const currentSurvey = (): EvidenceInput | null => hasSurvey ? { as_of: new Date().toISOString(), monitored: [], observations: [] } : null
const demo = { ...mall.demo, profile: mall.demo.profile as Profile }
const noReports: Reports = { links: [], turns: [], heading_unknown: false }
const newPlan = (node: string): Request => ({ node, status: 'ready', event: null })

function timedEvidence(state: Pick<Simulator, 'personal' | 'evidence'>) {
  return state.personal && state.evidence ? { ...state.evidence, as_of: new Date().toISOString() } : state.evidence
}

export function evidenceParameters(state: Pick<Simulator, 'personal' | 'evidence' | 'useSavedReports'>) {
  return { evidence: timedEvidence(state) ?? undefined, use_saved_reports: state.useSavedReports || undefined }
}

export function liveEvidenceExpiry(state: Pick<Simulator, 'personal' | 'evidence' | 'evidenceSnapshot' |
  'activeEvidenceSnapshot' | 'communitySnapshot'>) {
  const live = state.personal || !state.evidence
  return nextEvidenceExpiry(state.communitySnapshot, live ? state.evidenceSnapshot : null,
    live ? state.activeEvidenceSnapshot : null)
}

export const useSimulator = create<Simulator>((set, get) => {
  let controller: AbortController | undefined
  let refresh: AbortController | undefined
  let resolving: AbortController | undefined
  let fetchingCommunity: AbortController | undefined
  const edits = loadProfileEdits()
  let pending: Request = newPlan(demo.start)

  function calculate(request: Request) {
    if (get().recoveryHold || get().recoveryBusy) return
    pending = request
    controller?.abort()
    refresh?.abort()
    refresh = undefined
    const current = new AbortController()
    controller = current
    const { mobility, end, changes, strategy, reports } = get()
    set({ loading: true, error: null, routes: null, preview: null })
    void getRoutes({ start: request.node, previous: request.previous, walked: request.walked, segment: request.segment,
      end, profile: mobility, changes, strategy, reports, ...evidenceParameters(get()) }, current.signal).then(routes => {
      if (current.signal.aborted) return
      const prefix = routes.recovery_prefix
      const legs: MotionLeg[] = (routes.accessible?.legs ?? []).map(edge => ({ edge, from: 0, to: 1 }))
      if (prefix) legs.unshift(prefix)
      const status = plannedStatus(request.status, Boolean(routes.accessible), legs)
      const motion = get().motion
      const at = atNode(motion.node, motion.previous)
      const rests = (routes.accessible?.rests ?? []).map(stop => prefix ? { ...stop, index: stop.index + 1 } : stop)
      const continuingRest = rests[0]?.index === 0 && rests[0].feature === currentRest(motion)?.feature
      const approachDistance = prefix ? legDistance(prefix) : 0
      const approachSeconds = prefix
        ? prefix.edge.elevator
          ? elevatorSeconds * Math.abs(prefix.to - prefix.from)
          : legWalking(prefix) / mobility.endurance.speed
        : 0
      const egress = prefix?.exitOnly
        ? (prefix.edge.elevator ? ' The occupied elevator clears to the nearest landing.' : ' The visitor clears to their side of the barrier.')
        : ''
      const disruption = request.incident ? {
        features: request.incident.features,
        original: request.incident.original,
        status: routes.accessible ? 'rerouted' as const : 'blocked' as const,
        additional: routes.accessible ? Math.round((routes.accessible.distance + approachDistance - request.incident.distance) * 10) / 10 : null,
      } : null
      const outcome = routes.explanation || 'No accessible route available.'
      set({
        routes, status, loading: false, approachDistance, disruption, assessmentOffset: Number(Boolean(prefix)),
        approachSeconds: approachSeconds - (continuingRest ? motion.restElapsed ?? 0 : 0),
        motion: { ...at, legs, rests, walked: motion.walked ?? 0, restElapsed: continuingRest ? motion.restElapsed : 0,
          strandedSegment: request.segment && !prefix ? request.segment : undefined },
        notice: request.event ? request.event + egress + ' ' + outcome : null,
      })
    }).catch(issue => {
      if (current.signal.aborted) return
      set({ loading: false, error: issue instanceof BuildingRevisionError ? issue.message : 'The simulation server is unavailable. Try again in a moment.' })
    })
  }

  function holdRecovery(message: string) {
    controller?.abort()
    refresh?.abort()
    set(state => ({
      loading: false, recoveryBusy: false, recoveryRest: null, recoveryHold: true, recoveryMessage: message, status: 'blocked',
      routes: null, motion: { ...state.motion, rests: [], restElapsed: 0 },
    }))
  }

  function setInfrastructure(changes: Changes, event: string) {
    const { motion, status, routes, mobility, start, assessmentOffset, loading } = get()
    const changed = changedFixtures(get().changes, changes)
    const reopened = changed.some(id => changes[id] ?? defaultFeatures[id])
    set({ changes, preview: null })
    if (get().recoveryBusy || get().recoveryRest && disruptionEffect(motion, changed, routes?.resilience, assessmentOffset) === 'primary') {
      holdRecovery(event + ' Confirm a landmark again before continuing recovery.')
      return
    }
    if (get().recoveryHold || get().recoveryRest) return
    const inProgress = status !== 'blocked' && (status !== 'ready' || motion.node !== start || Boolean(motion.previous))
    if (!loading && inProgress && routes?.accessible) {
      const effect = disruptionEffect(motion, changed, routes.resilience, assessmentOffset)
      if (effect !== 'primary') {
        set({ notice: event + ' The remaining route is unchanged.' })
        if (effect === 'fallback' || reopened || refresh) reassess(motion, changes, event)
        return
      }
    }
    replan(event, changed)
  }

  function replan(event: string, changed: string[]) {
    const { motion, status, routes, mobility } = get()
    const incident = routes?.accessible && changed.length ? {
      features: changed, original: routes.accessible, distance: remainingDistance(motion),
    } : undefined
    calculate({ node: motion.node, previous: motion.previous, walked: mobility.endurance.max_distance === null ? undefined : motion.walked,
      segment: segmentPosition(motion), status, event, incident })
  }

  function reassess(motion: Motion, changes: Changes, event: string) {
    refresh?.abort()
    const current = new AbortController()
    refresh = current
    const { mobility, strategy, end, reports } = get()
    const { offset, ...itinerary } = remainingItinerary(motion, changes)
    void getFallbacks({ ...itinerary, end, strategy, changes, profile: mobility, reports, ...evidenceParameters(get()) }, current.signal).then(assessment => {
      if (current.signal.aborted) return
      const { routes } = get()
      if (routes) set({ routes: { ...routes, resilience: assessment }, assessmentOffset: offset,
        notice: event + (assessment ? ' Fallbacks reassessed. The remaining route is unchanged.' : ' Fallback report unavailable. The remaining route is unchanged.') })
    }).catch(() => {
      if (!current.signal.aborted) set({ notice: event + ' Fallback report unavailable. The remaining route is unchanged.' })
    }).finally(() => { if (refresh === current) refresh = undefined })
  }

  function clearEvidence() {
    resolving?.abort()
    set(state => ({ evidence: null, evidenceSnapshot: null, activeEvidenceSnapshot: null, useSavedReports: false,
      evidenceBusy: false, evidenceError: null, selectedEvidence: null,
      evidenceVersion: state.evidenceVersion + Number(Boolean(state.evidence) || state.useSavedReports) }))
  }

  async function setEvidence(input: EvidenceInput | null, event: string, restart = false) {
    resolving?.abort()
    const current = new AbortController()
    resolving = current
    set({ evidenceBusy: true, evidenceError: null })
    try {
      const useSaved = get().useSavedReports
      const evaluation = input ?? currentSurvey()
      const [snapshot, combined] = await Promise.all([
        evaluation ? getEvidence(evaluation, current.signal) : null,
        useSaved ? evaluation ? getEvidence(evaluation, current.signal, true) : getCommunityEvidence(current.signal) : null,
      ])
      if (current.signal.aborted) return false
      const old = get()
      const effective = useSaved ? combined : snapshot
      const changes = evidenceChanges(old.activeEvidenceSnapshot, effective)
      const alternative = old.routes?.uncertain_alternative
      const previewChanged = alternative && changes.changed.some(id => alternative.evidence?.features[id])
      set({
        evidence: input, evidenceSnapshot: snapshot, activeEvidenceSnapshot: effective, evidenceBusy: false, preview: null,
        evidenceVersion: old.evidenceVersion + Number(changes.revised || Boolean(old.evidence) !== Boolean(input)),
        ...(previewChanged && old.routes ? { routes: { ...old.routes, uncertain_alternative: null } } : {}),
        selectedEvidence: old.selectedEvidence && snapshot?.features[old.selectedEvidence]
          ? old.selectedEvidence : Object.keys(snapshot?.features ?? {})[0] ?? null,
      })
      if (restart) {
        reset()
      } else if (changes.changed.length) {
        const effect = disruptionEffect(old.motion, changes.changed, old.routes?.resilience, old.assessmentOffset)
        const lossAhead = disruptionEffect(old.motion, changes.lost, old.routes?.resilience, old.assessmentOffset) === 'primary'
        const atStart = old.status === 'ready' && old.motion.node === old.start && !old.motion.previous
        const regainedOption = changes.regained.some(id =>
          old.routes?.exclusions?.some(item => item.feature_id === id) || old.routes?.uncertain_alternative?.evidence?.features[id])
        if (old.recoveryBusy || old.recoveryRest && lossAhead) {
          holdRecovery(event + ' Evidence changed. Confirm a landmark again before continuing recovery.')
          return true
        }
        if (old.recoveryHold || old.recoveryRest || old.status === 'arrived') return true
        if (old.loading || !old.routes?.accessible || lossAhead || atStart && (effect !== 'none' || regainedOption)) {
          replan(event, changes.changed)
        } else {
          set({ notice: event + ' The remaining route is unchanged.' })
          if (effect !== 'none' || regainedOption || refresh) reassess(old.motion, old.changes, event)
        }
      }
      return true
    } catch {
      if (!current.signal.aborted) set({ evidenceBusy: false, evidenceError: 'The simulated evidence could not be evaluated. Try again.' })
      return false
    }
  }

  function applyCommunity(snapshot: EvidenceSnapshot | null, enabled: boolean, event = 'Community evidence changed.', expired = false) {
    const old = get()
    const delta = evidenceChanges(old.activeEvidenceSnapshot, snapshot)
    const action = communityRouteEffect(old.activeEvidenceSnapshot, snapshot, old.motion, old.status,
      old.routes?.resilience, old.assessmentOffset, old.loading || old.recoveryBusy, Boolean(old.routes?.accessible))
    const preview = old.routes?.uncertain_alternative
    const clearPreview = preview && delta.changed.some(id => preview.evidence?.features[id])
    const route = old.routes?.accessible
    const clearBadge = route && delta.lost.some(id => route.evidence?.features[id] === 'verified')
    set({
      activeEvidenceSnapshot: snapshot, useSavedReports: enabled, evidenceBusy: expired && old.evidenceBusy,
      evidenceVersion: old.evidenceVersion + Number(delta.changed.length > 0 || old.useSavedReports !== enabled),
      ...(old.routes && (clearPreview || clearBadge || action === 'fallbacks') ? { routes: {
        ...old.routes,
        accessible: clearBadge ? { ...route, evidence: undefined } : old.routes.accessible,
        uncertain_alternative: clearPreview ? null : preview,
        resilience: action === 'fallbacks' ? null : old.routes.resilience,
      } } : {}),
      ...(clearPreview || action !== 'none' ? { preview: null } : {}),
    })
    if ((old.recoveryBusy && action !== 'none') || (old.recoveryRest && action === 'replan')) {
      holdRecovery(event + ' Confirm a landmark again before continuing recovery.')
    } else if (!old.recoveryHold && !old.recoveryRest && action === 'replan') {
      if (expired && old.status === 'running') set({ status: 'paused' })
      if (expired) set({ notice: event })
      replan(event, delta.changed)
    } else if (!old.recoveryHold && !old.recoveryRest && action === 'fallbacks') {
      reassess(old.motion, old.changes, event)
    }
  }

  async function setSavedReports(enabled: boolean) {
    if (get().useSavedReports === enabled) return true
    resolving?.abort()
    const current = new AbortController()
    resolving = current
    set({ evidenceBusy: true, evidenceError: null })
    try {
      const { evidence, evidenceSnapshot } = get()
      const evaluation = evidence ?? currentSurvey()
      const snapshot = !enabled ? evidenceSnapshot : evaluation
        ? await getEvidence(evaluation, current.signal, true) : await getCommunityEvidence(current.signal)
      if (current.signal.aborted) return false
      applyCommunity(snapshot, enabled)
      return true
    } catch {
      if (!current.signal.aborted) set({ evidenceBusy: false, evidenceError: 'Community evidence could not be loaded. Try again.' })
      return false
    }
  }

  function expireLiveEvidence() {
    const state = get()
    const now = Date.now()
    const community = expireEvidence(state.communitySnapshot, now)
    if (community !== state.communitySnapshot) set({ communitySnapshot: community })
    if (state.evidence && !state.personal) return
    const local = expireEvidence(state.evidenceSnapshot, now)
    if (local !== state.evidenceSnapshot) set({ evidenceSnapshot: local })
    const effective = expireEvidence(state.activeEvidenceSnapshot, now)
    if (effective !== state.activeEvidenceSnapshot) {
      applyCommunity(effective, state.useSavedReports, 'Infrastructure evidence expired. Check the remaining route before continuing.', true)
    }
  }

  async function refreshCommunity() {
    expireLiveEvidence()
    fetchingCommunity?.abort()
    const current = new AbortController()
    fetchingCommunity = current
    set({ communityBusy: true })
    try {
      const [{ reports }, snapshot] = await Promise.all([
        getCommunityReports(current.signal), getCommunityEvidence(current.signal),
      ])
      if (current.signal.aborted) return
      const state = get()
      set({ communityReports: reports, communitySnapshot: expireEvidence(snapshot, Date.now()), communityError: false })
      const input = state.evidence
      const survey = input ? null : currentSurvey()
      if ((!state.useSavedReports && !survey) || state.evidenceBusy) return
      const revision = resolving
      const evaluation = timedEvidence(state) ?? survey
      const liveLocal = survey ?? (state.personal ? evaluation : null)
      const [local, combined] = await Promise.all([
        liveLocal ? getEvidence(liveLocal, current.signal) : null,
        state.useSavedReports && evaluation ? getEvidence(evaluation, current.signal, true) : snapshot,
      ])
      const latest = get()
      if (current.signal.aborted || latest.evidenceBusy || latest.evidence !== input ||
          resolving !== revision || latest.useSavedReports !== state.useSavedReports) return
      if (local) set({ evidenceSnapshot: expireEvidence(local, Date.now()), selectedEvidence: latest.selectedEvidence ?? Object.keys(local.features)[0] ?? null })
      const effective = state.useSavedReports ? combined : local
      applyCommunity(input && !state.personal ? effective : expireEvidence(effective, Date.now()), state.useSavedReports,
        state.useSavedReports ? 'Community evidence changed.' : 'Building evidence changed.')
    } catch (issue) {
      if (!current.signal.aborted) {
        set({ communityError: true })
        if (issue instanceof BuildingRevisionError) set({ error: issue.message, status: get().status === 'running' ? 'paused' : get().status })
      }
    } finally {
      if (!current.signal.aborted) set({ communityBusy: false })
    }
  }

  function reset(playback: PlaybackStatus = 'ready') {
    const { start } = get()
    controller?.abort()
    set({ confirmed: null, confirmationCurrent: false, reports: noReports, recoveryHold: false, recoveryRest: null, recoveryBusy: false, recoveryMessage: null,
      motion: atNode(start), status: 'ready', notice: null, disruption: null })
    calculate({ ...newPlan(start), status: playback })
  }

  async function recover(selection: RecoverySelection): Promise<boolean> {
    const state = get()
    const { motion, end, mobility, changes, strategy } = state
    if (!landmarks[selection.node] || state.loading || state.evidenceBusy) return false
    const current = new AbortController()
    controller?.abort()
    refresh?.abort()
    controller = current
    const exact = atCheckpoint(motion, selection.node)
    const previous = selection.previous || (exact ? motion.previous : undefined)
    const reports = { ...state.reports, heading_unknown: !previous }
    const walked = (motion.walked ?? 0) + (selection.extraWalking ?? 0)
    const unchanged = exact && !state.recoveryRest && !state.recoveryHold && state.routes?.accessible && previous === motion.previous &&
      state.routes.accessible.nodes.at(-1) === end
    const itinerary = unchanged ? remainingItinerary(motion, changes) : null
    set({ recoveryBusy: true, status: 'paused', preview: null, recoveryMessage: null })
    try {
      const result = await getRecovery({ start: selection.node, previous, walked, end, profile: mobility, changes,
        strategy, reports, ...evidenceParameters(state), reason: selection.reason, affected: selection.affected,
        remaining: itinerary?.nodes, rest_stops: itinerary?.rests }, current.signal)
      if (current.signal.aborted) return false
      const { routes, outcome } = result
      const summary = { confirmed: selection.node, confirmationCurrent: true, changes: result.changes, reports: result.reports,
        recoveryBusy: false, recoveryMessage: result.message, recoveryHold: outcome === 'hold',
        recoveryRest: result.rest_node, notice: null, error: null }
      if (outcome === 'keep') {
        set({ ...summary, motion: { ...motion, walked }, status: state.status === 'arrived' ? 'arrived' : 'paused' })
        if (changedFixtures(changes, result.changes).length || result.reports.links.length !== state.reports.links.length ||
            result.reports.turns.length !== state.reports.turns.length) reassess(get().motion, result.changes, result.message)
        return true
      }
      const legs = (routes?.accessible?.legs ?? []).map(edge => ({ edge, from: 0, to: 1 }))
      const rests = routes?.accessible?.rests ?? []
      const next = { ...atNode(selection.node, previous), legs, rests, walked }
      const fixture = selection.reason === 'elevator' ? selection.affected : undefined
      const affectedLink: Disruption['affectedLink'] = selection.affected && (selection.reason === 'blocked' || selection.reason === 'turn')
        ? [selection.node, selection.affected] : undefined
      const disruption = state.routes?.accessible && (fixture || affectedLink) ? {
        features: fixture ? [fixture] : [], affectedLink, original: state.routes.accessible,
        status: outcome === 'destination' || outcome === 'rest' ? 'rerouted' as const : 'blocked' as const,
        additional: exact && outcome === 'destination' && routes?.accessible
          ? Math.round((routes.accessible.distance - remainingDistance(motion)) * 10) / 10 : null,
      } : null
      set({ ...summary, routes, motion: next, assessmentOffset: 0, approachDistance: 0, approachSeconds: 0, disruption,
        status: outcome === 'rest' ? 'paused' : plannedStatus('paused', outcome === 'destination', legs) })
      return true
    } catch {
      if (!current.signal.aborted) holdRecovery('Recovery could not be checked. Stay where it is safe and confirm a landmark to try again.')
      return false
    }
  }

  return {
    ...demo,
    personal: false,
    confirmed: null,
    confirmationCurrent: false,
    reports: noReports,
    recoveryRest: null,
    recoveryHold: false,
    recoveryBusy: false,
    recoveryMessage: null,
    pause: () => { if (get().status === 'running') set({ status: 'paused' }) },
    recover,
    mobility: configured(demo.profile, edits),
    edits,
    demoProfile: false,
    enduranceDemoProfile: null,
    changes: {},
    evidence: null,
    evidenceSnapshot: null,
    activeEvidenceSnapshot: null,
    communitySnapshot: null,
    communityReports: [],
    communityBusy: false,
    communityError: false,
    useSavedReports: false,
    setSavedReports,
    refreshCommunity,
    expireLiveEvidence,
    selectedCommunity: null,
    selectCommunity: selectedCommunity => set({ selectedCommunity }),
    evidenceVersion: 0,
    evidenceBusy: false,
    evidenceError: null,
    selectedEvidence: null,
    selectEvidence: selectedEvidence => set({ selectedEvidence }),
    setEvidence,
    routes: null,
    loading: true,
    error: null,
    notice: null,
    approachDistance: 0,
    approachSeconds: 0,
    strategy: 'balanced',
    disruption: null,
    assessmentOffset: 0,
    preview: null,
    setPreview: preview => set({ preview }),
    setStrategy: strategy => {
      const { motion, status, mobility } = get()
      set({ strategy })
      if (get().recoveryRest || get().recoveryHold || get().recoveryBusy) return
      if (status === 'ready') reset()
      else calculate({ node: motion.node, previous: motion.previous, segment: segmentPosition(motion),
        walked: mobility.endurance.max_distance === null ? undefined : motion.walked, status, event: null })
    },
    status: 'ready',
    speed: 1,
    motion: atNode(demo.start),
    select: settings => {
      set(settings)
      if (settings.profile) set({ mobility: configured(settings.profile, get().edits), demoProfile: false, enduranceDemoProfile: null })
      reset()
    },
    beginPersonal: mobility => {
      set({ mobility, profile: mobility.preset, personal: true, useSavedReports: true })
      reset()
    },
    revisePersonal: mobility => {
      const { motion, status, recoveryBusy, recoveryRest, recoveryHold, confirmationCurrent } = get()
      const unconfirmedProgress = (status === 'running' || status === 'paused') && Boolean(motion.previous) && !confirmationCurrent
      set({ mobility, profile: mobility.preset, status: status === 'running' ? 'paused' : status,
        notice: null, recoveryMessage: null })
      if (status === 'arrived') {
        reset()
      } else if (recoveryBusy || recoveryRest || recoveryHold || unconfirmedProgress || segmentPosition(motion) || (motion.restElapsed ?? 0) > 0) {
        holdRecovery('Profile changed. Confirm a landmark to check your remaining route.')
      } else {
        replan('Route checked for your active profile.', [])
      }
    },
    disposePersonal: () => {
      controller?.abort()
      refresh?.abort()
      resolving?.abort()
      fetchingCommunity?.abort()
      pending = newPlan(demo.start)
      set(useSimulator.getInitialState(), true)
    },
    scenario: () => {
      clearEvidence()
      set({ ...demo, strategy: 'balanced', mobility: configured(demo.profile), demoProfile: true, enduranceDemoProfile: null, changes: {}, speed: 1 })
      reset()
    },
    enduranceScenario: () => {
      clearEvidence()
      const { start, end, profile, maxDistance } = mall.enduranceDemo
      const preset = profile as Profile
      const defaults = configured(preset)
      const mobility = { ...defaults, endurance: { ...defaults.endurance, max_distance: maxDistance } }
      set({ start, end, profile: preset, strategy: 'balanced', mobility, enduranceDemoProfile: mobility, demoProfile: true, changes: {}, speed: 1 })
      reset()
    },
    resilienceScenario: () => {
      clearEvidence()
      const { start, end, profile, maxDistance, changes } = mall.resilienceDemo
      const preset = profile as Profile
      const defaults = configured(preset)
      const mobility = { ...defaults, endurance: { ...defaults.endurance, max_distance: maxDistance } }
      set({ start, end, profile: preset, mobility, enduranceDemoProfile: mobility, demoProfile: true, changes,
        strategy: 'resilient', speed: 4 })
      reset()
    },
    updateProfile: mobility => {
      const { edits } = get()
      const next = { ...edits, [mobility.preset]: mobility }
      saveProfileEdits(next)
      const demo = get().enduranceDemoProfile
      set({ edits: next, mobility, profile: mobility.preset, demoProfile: false,
        enduranceDemoProfile: demo?.preset === mobility.preset ? null : demo })
      reset()
    },
    restoreProfile: () => {
      const { edits, profile } = get()
      const next = { ...edits }
      delete next[profile]
      saveProfileEdits(next)
      const demo = get().enduranceDemoProfile
      set({ edits: next, mobility: configured(profile), demoProfile: false, enduranceDemoProfile: demo?.preset === profile ? null : demo })
      reset()
    },
    activateProfile: (profile, play) => {
      const state = get()
      if (state.profile !== profile) {
        const demo = state.enduranceDemoProfile
        const mobility = demo?.preset === profile ? demo : configured(profile, state.edits)
        set({ profile, mobility, demoProfile: mobility === demo })
      }
      reset(play ? 'running' : 'ready')
    },
    toggle: id => {
      const { changes } = get()
      const feature = features.find(entry => entry.id === id)
      if (!feature) return
      const available = !(changes[id] ?? defaultFeatures[id])
      const next = { ...changes, [id]: available }
      const proposed = feature.type === 'proposed' || feature.type === 'proposed_rest'
      const action = available ? (proposed ? 'added' : 'restored') : (proposed ? 'removed' : feature.type === 'obstacle' ? 'obstructed' : 'closed')
      setInfrastructure(next, feature.label + ' ' + action + '.')
    },
    setInfrastructure,
    retry: () => calculate(pending),
    reset: () => reset(),
    play: () => {
      const { status, motion, loading, error, recoveryBusy } = get()
      if (loading || recoveryBusy || error || status === 'blocked' || (!motion.legs[motion.index] && !currentRest(motion))) return
      set({ status: status === 'running' ? 'paused' : 'running' })
    },
    setSpeed: speed => set({ speed }),
    tick: delta => {
      const { status, loading, error, motion, speed, profile, mobility, routes, changes, end, evidenceBusy, recoveryBusy, recoveryRest } = get()
      if (status !== 'running' || loading || error || evidenceBusy || recoveryBusy) return
      const preset = profileById[profile]
      const time = Math.min(delta, .07) * speed * preset.speed / preset.endurance.speed
      const moved = currentRest(motion)
        ? restProgress(motion, time, changes)
        : advance(motion, time * mobility.endurance.speed, changes)
      if (recoveryRest && moved.node === recoveryRest && !currentRest(moved) && moved.index >= moved.legs.length) {
        if (moved.walked !== 0 || moved.restIndex !== moved.rests?.length) {
          holdRecovery('The planned rest could not be completed. Confirm a landmark before continuing.')
          return
        }
        set({ motion: moved, recoveryRest: null, recoveryMessage: null, status: 'paused' })
        calculate({ node: moved.node, previous: moved.previous, walked: moved.walked, status: 'paused', event: 'Rest complete.' })
        return
      }
      const next = moved.index >= moved.legs.length && !currentRest(moved) ? routes?.accessible && moved.node === end ? 'arrived' : 'blocked' : status
      const leftCheckpoint = motion.node !== moved.node || motion.index !== moved.index || moved.progress > 0
      set(state => ({ motion: moved, status: next, confirmationCurrent: state.confirmationCurrent && !leftCheckpoint,
        ...(next === 'arrived' ? { notice: null, recoveryMessage: null, disruption: null } : {}) }))
    },
  }
})
