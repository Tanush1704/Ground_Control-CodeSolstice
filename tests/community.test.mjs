import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
})
after(() => vite.close())
const { communityEvidenceLabel, communityRouteEffect, scannerReport } = await vite.ssrLoadModule('/src/simulation/community.ts')
const { useSimulator } = await vite.ssrLoadModule('/src/simulation/store.ts')

const as_of = '2026-12-18T12:00:00Z'
const evidence = (states, time = as_of) => ({
  as_of: time, features: Object.fromEntries(Object.entries(states).map(([id, state]) => [id, { state, observations: [] }])),
})
const leg = { from: 'west_ground', to: 'west_ground_cabin', distance: 1, walking_distance: 1, boarding: 'west_lift' }
const motion = {
  node: 'west_ground', previous: 'west_south', walked: 9.1, index: 0, progress: .2,
  legs: [{ edge: leg, from: 0, to: 1 }], rests: [],
}
const assessment = { failures: [{ last_use: 0, checks: [{ index: 0, recovery_features: ['east_lift'] }] }] }

test('community refresh distinguishes the active leg, fallback, expiry, and unrelated fixtures', () => {
  const before = evidence({ east_lift: 'verified', west_bench: 'unavailable' })
  const effect = (states, position = motion) => communityRouteEffect(before, evidence(states, '2026-12-18T12:00:30Z'),
    position, 'running', assessment, 0, false, true)
  assert.equal(effect({ east_lift: 'verified', west_bench: 'unavailable' }), 'none')
  assert.equal(effect({ east_lift: 'verified', west_bench: 'stale' }), 'none')
  assert.equal(effect({ east_lift: 'unavailable', west_bench: 'unavailable' }), 'fallbacks')
  assert.equal(effect({ east_lift: 'verified', west_bench: 'unavailable', west_lift: 'conflicting' }), 'replan')
  assert.equal(effect({ east_lift: 'verified', west_bench: 'unavailable', west_lift: 'conflicting' }, { ...motion, index: 1 }), 'none')
})

test('scanner publishes structured fields and community operational labels remain qualified', () => {
  assert.deepEqual(scannerReport('west_ground', 'west_lift', 'notice', 'upload', 15), {
    landmark_id: 'west_ground', feature_id: 'west_lift', observation_type: 'closure',
    source: 'Visitor-confirmed scanner · uploaded photo', valid_for_seconds: 900,
  })
  assert.equal(communityEvidenceLabel('verified'), 'Reported operational')
})

test('polling keeps unaffected navigation intact and replans with the same live walking budget when needed', async t => {
  const initial = useSimulator.getInitialState()
  const mobility = { ...initial.mobility, endurance: { ...initial.mobility.endurance, max_distance: 16 } }
  const routes = { conventional: null, accessible: { nodes: [leg.from, leg.to], legs: [leg], distance: 1 }, explanation: null }
  useSimulator.setState({ ...initial, loading: false, motion, mobility, status: 'paused', routes }, true)
  t.after(() => useSimulator.setState(initial, true))
  const received = []
  let snapshot = evidence({ garden_bench: 'unavailable' })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    received.push([url, options?.body ? JSON.parse(options.body) : null])
    if (url.includes('reports?')) return Response.json({ reports: [], next_before_id: null })
    if (url.endsWith('reports/evidence')) return Response.json(snapshot)
    if (url.endsWith('/routes')) return Response.json({ conventional: null, accessible: null, explanation: 'No path.' })
    throw new Error('Unexpected request: ' + url)
  })
  await useSimulator.getState().refreshCommunity()
  assert.equal(received.length, 2)
  assert.equal(useSimulator.getState().useSavedReports, false)
  await useSimulator.getState().setSavedReports(true)
  assert.equal(useSimulator.getState().motion, motion)
  snapshot = evidence({ garden_bench: 'stale' }, '2026-12-18T12:00:30Z')
  await useSimulator.getState().refreshCommunity()
  assert.equal(received.filter(([url]) => url.endsWith('/routes')).length, 0)
  snapshot = evidence({ garden_bench: 'stale', west_lift: 'unavailable' })
  await useSimulator.getState().refreshCommunity()
  const requests = received.filter(([url]) => url.endsWith('/routes'))
  assert.equal(requests.length, 1)
  const [, request] = requests[0]
  assert.equal(request.use_saved_reports, true)
  assert.equal(request.walked, 9.1)
  assert.equal(request.previous, motion.previous)
  assert.deepEqual(request.segment, { source: leg.from, target: leg.to, progress: .2 })
})

test('personal routing applies saved requirements, rechecks edits in place and clears state on sign-out', async t => {
  const initial = useSimulator.getInitialState()
  const personal = { ...initial.mobility, hard: { ...initial.mobility.hard, passage: 1.13 },
    endurance: { ...initial.mobility.endurance, max_distance: 30 } }
  const edited = { ...personal, hard: { ...personal.hard, passage: 1.24 } }
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body), credentials: options.credentials, signal: options.signal })
    return Response.json({ conventional: null, accessible: null, explanation: 'No path.' })
  })
  t.after(() => useSimulator.getState().disposePersonal())
  useSimulator.getState().beginPersonal(personal)
  assert.equal(requests[0].credentials, 'omit')
  assert.equal(requests[0].body.use_saved_reports, true)
  assert.deepEqual(requests[0].body.profile, personal)
  useSimulator.setState({ motion: { ...motion, progress: 0 }, status: 'running', confirmed: 'west_ground', confirmationCurrent: true })
  useSimulator.getState().revisePersonal(edited)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].signal.aborted, true)
  assert.deepEqual(requests[1].body.profile, edited)
  assert.equal(requests[1].body.walked, motion.walked)
  assert.equal(requests[1].body.previous, motion.previous)
  assert.equal(requests[1].body.segment, undefined)
  assert.equal(useSimulator.getState().status, 'paused')
  useSimulator.getState().disposePersonal()
  assert.equal(requests[1].signal.aborted, true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(useSimulator.getState(), initial)
})

test('changing mobility between waypoints holds playback and preserves walking until landmark confirmation', async t => {
  const initial = useSimulator.getInitialState()
  const mobility = { ...initial.mobility, endurance: { ...initial.mobility.endurance, max_distance: 16 } }
  useSimulator.setState({ ...initial, personal: true, motion, loading: false, status: 'running' }, true)
  t.after(() => useSimulator.getState().disposePersonal())
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must wait for a checkpoint') })
  useSimulator.getState().revisePersonal(mobility)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(useSimulator.getState().status, 'blocked')
  assert.equal(useSimulator.getState().recoveryHold, true)
  assert.equal(useSimulator.getState().motion.walked, motion.walked)
  assert.equal(useSimulator.getState().motion.progress, motion.progress)
  assert.equal(useSimulator.getState().mobility, mobility)
  assert.match(useSimulator.getState().recoveryMessage, /confirm a landmark/i)
})

test('personal evidence uses current time without changing the fixed Judge clock', async () => {
  const { evidenceParameters } = await vite.ssrLoadModule('/src/simulation/store.ts')
  const input = { as_of, monitored: ['west_lift'], observations: [] }
  const before = Date.now()
  const actual = evidenceParameters({ personal: true, evidence: input, useSavedReports: true })
  assert.ok(Date.parse(actual.evidence.as_of) >= before && Date.parse(actual.evidence.as_of) <= Date.now())
  assert.equal(evidenceParameters({ personal: false, evidence: input, useSavedReports: false }).evidence.as_of, as_of)
})

test('live expiry preserves a journey and removes expired route and fallback claims even when refresh fails', async t => {
  const initial = useSimulator.getInitialState()
  const mobility = { ...initial.mobility, endurance: { ...initial.mobility.endurance, max_distance: 16 } }
  const snapshot = evidence({ west_lift: 'verified', east_lift: 'verified', garden_bench: 'unavailable' })
  const now = Date.now()
  snapshot.features.west_lift.recheck_at = new Date(now + 10_000).toISOString()
  snapshot.features.east_lift.recheck_at = new Date(now).toISOString()
  snapshot.features.garden_bench.recheck_at = new Date(now).toISOString()
  const route = { nodes: [leg.from, leg.to], legs: [leg], distance: 1,
    evidence: { status: 'verified', features: { west_lift: 'verified' }, freshness_cost: 0 } }
  useSimulator.setState({ ...initial, activeEvidenceSnapshot: snapshot, communitySnapshot: snapshot,
    useSavedReports: true, motion, mobility, confirmed: motion.node, confirmationCurrent: true,
    routes: { accessible: route, resilience: assessment }, loading: false, status: 'running' }, true)
  t.after(() => useSimulator.getState().disposePersonal())
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push([url, options?.body ? JSON.parse(options.body) : null])
    throw new Error('Offline')
  })
  await useSimulator.getState().refreshCommunity()
  let state = useSimulator.getState()
  assert.equal(state.activeEvidenceSnapshot.features.east_lift.state, 'stale')
  assert.equal(state.activeEvidenceSnapshot.features.garden_bench.state, 'stale')
  assert.equal(state.routes.resilience, null)
  assert.equal(state.motion, motion)
  assert.equal(state.status, 'running')
  assert.equal(state.communityError, true)
  assert.equal(requests.filter(([url]) => url.endsWith('/routes')).length, 0)
  t.mock.method(Date, 'now', () => now + 10_000)
  state.expireLiveEvidence()
  state = useSimulator.getState()
  assert.equal(state.activeEvidenceSnapshot.features.west_lift.state, 'stale')
  assert.equal(state.status, 'paused')
  assert.equal(state.motion, motion)
  assert.equal(state.confirmed, motion.node)
  assert.equal(state.confirmationCurrent, true)
  assert.equal(state.routes, null)
  assert.match(state.notice, /evidence expired/i)
  const request = requests.find(([url]) => url.endsWith('/routes'))[1]
  assert.equal(request.walked, 9.1)
  assert.equal(request.segment.progress, .2)
})

test('an elapsed wall clock does not advance the Guest Mode demonstration clock', () => {
  const initial = useSimulator.getInitialState()
  const snapshot = evidence({ west_lift: 'verified' })
  snapshot.features.west_lift.recheck_at = '2026-12-18T12:01:00Z'
  useSimulator.setState({ ...initial, evidence: { as_of, monitored: ['west_lift'], observations: [] },
    evidenceSnapshot: snapshot, activeEvidenceSnapshot: snapshot }, true)
  try {
    useSimulator.getState().expireLiveEvidence()
    assert.equal(useSimulator.getState().activeEvidenceSnapshot, snapshot)
  } finally {
    useSimulator.getState().disposePersonal()
  }
})

test('profile changes at an unconfirmed waypoint preserve progress and wait for landmark confirmation', t => {
  const initial = useSimulator.getInitialState()
  const position = { ...motion, progress: 0, walked: 8 }
  useSimulator.setState({ ...initial, personal: true, motion: position, loading: false, status: 'paused' }, true)
  t.after(() => useSimulator.getState().disposePersonal())
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must wait for a checkpoint') })
  useSimulator.getState().revisePersonal(initial.mobility)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(useSimulator.getState().recoveryHold, true)
  assert.equal(useSimulator.getState().motion.walked, 8)
  assert.equal(useSimulator.getState().notice, null)
})
