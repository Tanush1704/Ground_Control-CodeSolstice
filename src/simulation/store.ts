import { create } from 'zustand'
import { getRoutes } from './api'
import { defaultFeatures, elevatorSeconds, features, mall, type Changes, type Profile, type RoutePair } from './mall'
import { configured, loadProfileEdits, profileById, saveProfileEdits, type Mobility, type ProfileEdits } from './mobility'
import { advance, atNode, currentRest, handoff, legDistance, legWalking, plannedStatus, restProgress, type Motion, type MotionLeg, type PlaybackStatus } from './motion'

type Request = { node: string; previous?: string; walked?: number; prefix: MotionLeg | null; status: PlaybackStatus; event: string | null }
type Simulator = {
  start: string
  end: string
  profile: Profile
  mobility: Mobility
  edits: ProfileEdits
  demoProfile: boolean
  enduranceDemoProfile: Mobility | null
  changes: Changes
  routes: RoutePair | null
  loading: boolean
  error: string | null
  notice: string | null
  approachDistance: number
  approachSeconds: number
  status: PlaybackStatus
  speed: number
  motion: Motion
  select: (settings: Partial<Pick<Simulator, 'start' | 'end' | 'profile'>>) => void
  scenario: () => void
  enduranceScenario: () => void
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

const demo = { ...mall.demo, profile: mall.demo.profile as Profile }
const newPlan = (node: string): Request => ({ node, prefix: null, status: 'ready', event: null })

export const useSimulator = create<Simulator>((set, get) => {
  let controller: AbortController | undefined
  const edits = loadProfileEdits()
  let pending: Request = newPlan(demo.start)

  function calculate(request: Request) {
    pending = request
    controller?.abort()
    const current = new AbortController()
    controller = current
    const { mobility, end, changes } = get()
    set({ loading: true, error: null, routes: null })
    void getRoutes({ start: request.node, previous: request.previous, walked: request.walked, end, profile: mobility, changes }, current.signal).then(routes => {
      if (current.signal.aborted) return
      const legs = (routes.accessible?.legs ?? []).map(edge => ({ edge, from: 0, to: 1 }))
      if (request.prefix) legs.unshift(request.prefix)
      const status = plannedStatus(request.status, Boolean(routes.accessible), legs)
      const motion = get().motion
      const at = request.prefix ? atNode(motion.node, motion.previous) : atNode(request.node, request.previous)
      const rests = (routes.accessible?.rests ?? []).map(stop => request.prefix ? { ...stop, index: stop.index + 1 } : stop)
      const continuingRest = rests[0]?.index === 0 && rests[0].feature === currentRest(motion)?.feature
      const approachSeconds = request.prefix
        ? request.prefix.edge.elevator
          ? elevatorSeconds * Math.abs(request.prefix.to - request.prefix.from)
          : legWalking(request.prefix) / mobility.endurance.speed
        : 0
      const egress = request.prefix?.exitOnly
        ? (request.prefix.edge.elevator ? ' The occupied elevator clears to the nearest landing.' : ' The visitor clears to their side of the barrier.')
        : ''
      const outcome = routes.explanation || 'No accessible route available.'
      set({
        routes, status, loading: false, approachDistance: request.prefix ? legDistance(request.prefix) : 0,
        approachSeconds: approachSeconds - (continuingRest ? motion.restElapsed ?? 0 : 0),
        motion: { ...at, legs, rests, walked: motion.walked ?? 0, restElapsed: continuingRest ? motion.restElapsed : 0 },
        notice: request.event ? request.event + egress + ' ' + outcome : null,
      })
    }).catch(() => {
      if (current.signal.aborted) return
      set({ loading: false, error: 'The simulation server is unavailable. Try again in a moment.' })
    })
  }

  function setInfrastructure(changes: Changes, event: string) {
    const { motion, status } = get()
    set({ changes })
    const location = handoff(motion, changes)
    const edge = location.prefix
    const previous = edge ? (edge.to ? edge.edge.from : edge.edge.to) : motion.previous
    const walked = get().mobility.endurance.max_distance === null
      ? undefined
      : (motion.walked ?? 0) + (edge ? legWalking(edge) : 0)
    calculate({ ...location, previous, walked, status, event })
  }

  function reset(playback: PlaybackStatus = 'ready') {
    const { start } = get()
    set({ motion: atNode(start), status: 'ready', notice: null })
    calculate({ ...newPlan(start), status: playback })
  }

  return {
    ...demo,
    mobility: configured(demo.profile, edits),
    edits,
    demoProfile: false,
    enduranceDemoProfile: null,
    changes: {},
    routes: null,
    loading: true,
    error: null,
    notice: null,
    approachDistance: 0,
    approachSeconds: 0,
    status: 'ready',
    speed: 1,
    motion: atNode(demo.start),
    select: settings => {
      set(settings)
      if (settings.profile) set({ mobility: configured(settings.profile, get().edits), demoProfile: false, enduranceDemoProfile: null })
      reset()
    },
    scenario: () => {
      set({ ...demo, mobility: configured(demo.profile), demoProfile: true, enduranceDemoProfile: null, changes: {}, speed: 1 })
      reset()
    },
    enduranceScenario: () => {
      const { start, end, profile, maxDistance } = mall.enduranceDemo
      const preset = profile as Profile
      const defaults = configured(preset)
      const mobility = { ...defaults, endurance: { ...defaults.endurance, max_distance: maxDistance } }
      set({ start, end, profile: preset, mobility, enduranceDemoProfile: mobility, demoProfile: true, changes: {}, speed: 1 })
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
      const { status, motion, loading, error } = get()
      if (loading || error || status === 'blocked' || !motion.legs[motion.index]) return
      set({ status: status === 'running' ? 'paused' : 'running' })
    },
    setSpeed: speed => set({ speed }),
    tick: delta => {
      const { status, loading, error, motion, speed, profile, mobility, routes, changes, end } = get()
      if (status !== 'running' || loading || error) return
      const preset = profileById[profile]
      const time = Math.min(delta, .07) * speed * preset.speed / preset.endurance.speed
      const moved = currentRest(motion)
        ? restProgress(motion, time, changes)
        : advance(motion, time * mobility.endurance.speed, changes)
      const next = moved.index >= moved.legs.length ? routes?.accessible && moved.node === end ? 'arrived' : 'blocked' : status
      set({ motion: moved, status: next })
    },
  }
})
