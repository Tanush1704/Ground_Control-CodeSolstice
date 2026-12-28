import { create } from 'zustand'
import { getRoutes } from './api'
import { defaultFeatures, features, mall, profiles, type Changes, type Profile, type RoutePair } from './mall'
import { advance, atNode, handoff, type Motion, type MotionLeg } from './motion'

type Status = 'ready' | 'running' | 'paused' | 'arrived' | 'blocked'
type Request = { node: string; prefix: MotionLeg | null; emergency: boolean; status: Status; event: string | null }
type Simulator = {
  start: string
  end: string
  profile: Profile
  changes: Changes
  routes: RoutePair | null
  loading: boolean
  error: string | null
  notice: string | null
  status: Status
  speed: number
  motion: Motion
  select: (settings: Partial<Pick<Simulator, 'start' | 'end' | 'profile'>>) => void
  scenario: () => void
  toggle: (feature: string) => void
  retry: () => void
  reset: () => void
  play: () => void
  setSpeed: (speed: number) => void
  tick: (delta: number) => void
}

const demo = { ...mall.demo, profile: mall.demo.profile as Profile }
const newPlan = (node: string): Request => ({ node, prefix: null, emergency: false, status: 'ready', event: null })

export const useSimulator = create<Simulator>((set, get) => {
  let controller: AbortController | undefined
  let pending: Request = newPlan(demo.start)

  function calculate(request: Request) {
    pending = request
    controller?.abort()
    const current = new AbortController()
    controller = current
    const { profile, end, changes } = get()
    set({ loading: true, error: null, routes: null })
    void getRoutes({ start: request.node, end, profile, changes }, current.signal).then(routes => {
      if (current.signal.aborted) return
      const legs = (routes.accessible?.legs ?? []).map(edge => ({ edge, from: 0, to: 1 }))
      if (request.prefix) legs.unshift(request.prefix)
      const status = legs.length
        ? request.status === 'running' || request.status === 'paused' ? request.status : 'ready'
        : routes.accessible ? 'arrived' : 'blocked'
      const outcome = routes.accessible ? routes.explanation : 'No accessible route remains.'
      const egress = request.emergency ? ' The visitor clears the affected segment to a safe graph node.' : ''
      set({
        routes, status, loading: false,
        motion: { node: request.node, legs, index: 0, progress: 0 },
        notice: request.event ? request.event + egress + ' ' + outcome : null,
      })
    }).catch(() => {
      if (current.signal.aborted) return
      set({ loading: false, error: 'The simulation server is unavailable. Start FastAPI and try again.' })
    })
  }

  function reset() {
    const { start } = get()
    set({ motion: atNode(start), status: 'ready', notice: null })
    calculate(newPlan(start))
  }

  return {
    ...demo,
    changes: {},
    routes: null,
    loading: true,
    error: null,
    notice: null,
    status: 'ready',
    speed: 1,
    motion: atNode(demo.start),
    select: settings => { set(settings); reset() },
    scenario: () => { set({ ...demo, changes: {}, speed: 1 }); reset() },
    toggle: id => {
      const { changes, motion, status } = get()
      const feature = features.find(entry => entry.id === id)
      if (!feature) return
      const available = !(changes[id] ?? defaultFeatures[id])
      const next = { ...changes, [id]: available }
      set({ changes: next })
      const location = handoff(motion, next)
      const action = available ? (feature.type === 'proposed' ? 'added' : 'restored') : (feature.type === 'obstacle' ? 'obstructed' : 'closed')
      calculate({ ...location, status, event: feature.label + ' ' + action + '.' })
    },
    retry: () => calculate(pending),
    reset,
    play: () => {
      const { status, motion, loading, error } = get()
      if (loading || error || !motion.legs[motion.index]) return
      set({ status: status === 'running' ? 'paused' : 'running' })
    },
    setSpeed: speed => set({ speed }),
    tick: delta => {
      const { status, loading, error, motion, speed, profile, routes } = get()
      if (status !== 'running' || loading || error) return
      const rate = profiles.find(item => item.id === profile)!.speed
      const moved = advance(motion, Math.min(delta, .07) * speed * rate)
      const next = moved.index >= moved.legs.length ? routes?.accessible ? 'arrived' : 'blocked' : status
      set({ motion: moved, status: next })
    },
  }
})
