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
