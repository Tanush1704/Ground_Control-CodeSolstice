import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
})
after(() => vite.close())

const { advance, atNode, currentRest, handoff, restProgress, legDistance, rawProgress, motionFloor, motionPosition, plannedStatus } = await vite.ssrLoadModule('/src/simulation/motion.ts')
const { liftDoorOffset, makeFloor, verticalFlights } = await vite.ssrLoadModule('/src/simulation/geometry.ts')
const { mall, nodes, profiles } = await vite.ssrLoadModule('/src/simulation/mall.ts')
const { addEvidence, advanceEvidence, evidenceChanges, exampleEvidence } = await vite.ssrLoadModule('/src/simulation/evidence.ts')
const { changedFixtures, disruptionEffect, remainingItinerary } = await vite.ssrLoadModule('/src/simulation/resilience.ts')
const { atCheckpoint, nextCheckpoint } = await vite.ssrLoadModule('/src/simulation/checkpoints.ts')
const { nextInstruction } = await vite.ssrLoadModule('/src/simulation/guidance.ts')

const corridor = { from: 'west_south', to: 'west_ground', feature: 'west_corridor', distance: 4 }
const elevator = { from: 'west_ground_cabin', to: 'west_upper_cabin', elevator: 'west_lift', distance: 6 }

function onEdge(edge, progress) {
  return { ...atNode(edge.from), legs: [{ edge, from: 0, to: 1 }], progress }
}

test('planned travel never enters a closed corridor or lift', () => {
  for (const [edge, feature] of [[corridor, 'west_corridor'], [elevator, 'west_lift']]) {
    assert.deepEqual(advance(onEdge(edge, 0), 100, { [feature]: false }), atNode(edge.from))
  }
})

test('corridor closure clears the visitor on their side of the barrier', () => {
  for (const progress of [.3, .7]) {
    const changes = { west_corridor: false }
    const move = handoff(onEdge(corridor, progress), changes)
    assert.equal(move.prefix.exitOnly, true)
    assert.equal(rawProgress(move.prefix, 0), progress)
    const motion = { ...atNode(corridor.from), legs: [move.prefix] }
    const part = advance(motion, .25, changes)
    assert.equal(rawProgress(move.prefix, part.progress) < .5, progress < .5)
    assert.equal(advance(motion, 100, changes).node, move.node)
  }
})

test('an occupied elevator clears only to its nearer landing', () => {
  const changes = { west_lift: false }
  const move = handoff(onEdge(elevator, .7), changes)
  assert.equal(move.node, elevator.to)
  assert.equal(move.prefix.exitOnly, true)
  const onward = { ...atNode(elevator.from), legs: [move.prefix, { edge: elevator, from: 1, to: 0 }] }
  assert.deepEqual(advance(onward, 100, changes), atNode(elevator.to, elevator.from))
})

test('the current edge adds remaining distance when the route is calculated from its endpoint', () => {
  const move = handoff(onEdge(corridor, .25), {})
  assert.equal(move.node, corridor.to)
  assert.equal(legDistance(move.prefix), 3)
})

test('arrival direction survives a replan at the same waypoint', () => {
  const arrived = advance(onEdge(corridor, .75), 1, {})
  assert.equal(arrived.previous, corridor.from)
  const replanned = atNode(handoff(arrived, {}).node, arrived.previous)
  assert.equal(handoff(replanned, {}).node, corridor.to)
  assert.equal(replanned.previous, corridor.from)
})

test('same-floor navigation edges clear the procedural room walls', () => {
  const walls = [makeFloor(0), makeFloor(1)].map(shapes => shapes.filter(shape => shape.wall))
  for (const { from, to } of mall.edges) {
    const a = nodes[from], b = nodes[to]
    if (a.floor !== b.floor) continue
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 25)
    for (let i = 0; i <= steps; i++) {
      const x = a.x + (b.x - a.x) * i / steps
      const z = a.z + (b.z - a.z) * i / steps
      const radius = .23
      const collision = walls[a.floor].some(({ at, size }) =>
        Math.abs(at[0] - x) < size[0] / 2 + radius && Math.abs(at[2] - z) < size[2] / 2 + radius)
      assert.equal(collision, false, `${from} → ${to} at ${x.toFixed(2)}, ${z.toFixed(2)}`)
    }
  }
})

test('wheelchair and standing camera eye heights differ', () => {
  const eyes = Object.fromEntries(profiles.map(profile => [profile.id, profile.eyeHeight]))
  assert.ok(eyes.pedestrian - eyes.wheelchair > .4)
  assert.ok(eyes.elderly > eyes.wheelchair)
})

test('every Grandview passage stays on a floor or lift platform and clears static obstacles', () => {
  const surfaces = [0, 1].map(level => makeFloor(level))
  const [west, east] = Object.values(mall.accessibility.lifts)
  const inside = (x, z, centerX, centerZ, width, depth) =>
    Math.abs(x - centerX) <= width / 2 + .001 && Math.abs(z - centerZ) <= depth / 2 + .001
  for (const edge of mall.edges) {
    const a = nodes[edge.from], b = nodes[edge.to]
    if (a.floor !== b.floor) continue
    for (let i = 0; i <= 100; i++) {
      const [x, y, z] = motionPosition(onEdge(edge, i / 100), 'building')
      const foot = y - a.floor * mall.floorHeight - .12
      const shapes = surfaces[a.floor]
      assert.ok(shapes.some(shape => shape.finish === 'stone' && inside(x, z, shape.at[0], shape.at[2], shape.size[0], shape.size[2])) ||
        [west, east].some(lift => inside(x, z, lift.x, lift.front - lift.cabinDepth / 2, lift.cabinWidth, lift.cabinDepth)),
      edge.from + ' → ' + edge.to + ' is off its modeled support')
      const obstruction = shapes.find(shape => {
        if (shape.at[1] + shape.size[1] / 2 < foot + .22 || shape.at[1] - shape.size[1] / 2 > foot + 1.74) return false
        const dx = Math.max(0, Math.abs(x - shape.at[0]) - shape.size[0] / 2)
        const dz = Math.max(0, Math.abs(z - shape.at[2]) - shape.size[2] / 2)
        return Math.hypot(dx, dz) < .36
      })
      assert.equal(obstruction, undefined, edge.from + ' → ' + edge.to + ' intersects a wall, rail or fixture')
    }
  }
})

test('upper concourse crosses the stair and escalator mouths beyond their handrails', () => {
  assert.equal(verticalFlights.length, 2)
  for (const { bottom, top } of verticalFlights) {
    const concourse = mall.edges.find(edge => edge.from === top.id)
    assert.ok(concourse)
    assert.equal(nodes[concourse.to].floor, top.floor)
    // Leave the upper walking line clear of the handrails at the end of the flight.
    assert.ok(top.z - nodes[concourse.to].z >= .6)
    assert.ok(top.z < bottom.z)
  }
  for (const [key, lift] of Object.entries(mall.accessibility.lifts)) {
    for (const floor of ['ground', 'upper']) {
      const id = key.replace('_lift', '_' + floor)
      assert.ok(nodes[id].z - lift.front >= .55)
      assert.ok(Math.abs(nodes[id + '_cabin'].z - (lift.front - lift.cabinDepth / 2)) < .001)
    }
  }
})

test('an elevator ride changes the physical elevation and floor guidance', () => {
  const rider = onEdge(elevator, .5)
  assert.equal(motionFloor(rider), null)
  assert.ok(Math.abs(motionPosition(rider, 'building')[1] - 2.42) < .001)
  assert.equal(nextInstruction(rider, 'cinema').text, 'Ride the west elevator')
  assert.equal(nextInstruction(rider, 'cinema').detail, 'Exit at first floor')
  assert.equal(motionFloor(advance(rider, 5, {})), 1)
})

test('upcoming turn guidance uses the next graph leg', () => {
  const head = { from: 'entrance', to: 'south', distance: 6.1 }
  const west = { from: 'south', to: 'west_south', distance: 6 }
  const motion = onEdge(head, .3)
  motion.legs.push({ edge: west, from: 0, to: 1 })
  assert.deepEqual(nextInstruction(motion, 'cinema'), { icon: 'left', text: 'Turn left', detail: 'In 5 m' })
})

test('an inaccessible reroute holds a paused visitor in place unless immediate clearance is needed', () => {
  const safe = handoff(onEdge(corridor, .3), {}).prefix
  const egress = handoff(onEdge(corridor, .3), { west_corridor: false }).prefix
  assert.equal(plannedStatus('paused', false, [safe]), 'blocked')
  assert.equal(plannedStatus('running', false, [safe]), 'running')
  assert.equal(plannedStatus('paused', false, [egress]), 'running')
  assert.equal(plannedStatus('blocked', true, [safe]), 'ready')
})

test('out-of-service lift doors stay closed at the landing but clear an occupied threshold', () => {
  assert.equal(liftDoorOffset(0, .32, true, false, false).displacement, .41)
  assert.equal(liftDoorOffset(0, .32, true, true, false).displacement, 1.18)
  assert.deepEqual(liftDoorOffset(0, 0, true, false, true), { displacement: 1.18, immediate: true })
  assert.equal(liftDoorOffset(0, 0, false, true, false).displacement, .41)
  assert.equal(liftDoorOffset(1.2, 0, true, true, false).displacement, .41)
})

test('walking stops at a scheduled bench until the full rest is taken', () => {
  const first = { ...corridor, walking_distance: 4 }
  const second = { ...corridor, from: corridor.to, to: corridor.from, walking_distance: 4 }
  const stop = { index: 1, seconds: 25, node: first.to, feature: 'west_bench' }
  const journey = {
    ...atNode(first.from),
    legs: [first, second].map(edge => ({ edge, from: 0, to: 1 })),
    rests: [stop],
    walked: 1,
  }
  const bench = advance(journey, 10, {})
  assert.equal(bench.walked, 5)
  assert.equal(bench.index, 1)
  assert.deepEqual(currentRest(bench), stop)
  assert.equal(nextInstruction(bench, second.to).icon, 'rest')
  assert.equal(advance(bench, 100, {}).index, 1)
  const partial = restProgress(bench, 24, {})
  assert.equal(partial.walked, 5)
  assert.equal(restProgress(partial, 10, { west_bench: false }).walked, 5)
  const rested = restProgress(partial, 1, {})
  assert.equal(rested.walked, 0)
  assert.equal(currentRest(rested), undefined)
  assert.equal(advance(rested, 100, {}).walked, 4)
})

test('partial walking and reroute egress count actual distance, while lift travel adds zero', () => {
  const onFoot = { ...corridor, walking_distance: 4 }
  const moving = advance({ ...onEdge(onFoot, 0), walked: 1 }, 1.25, {})
  const clearance = handoff(moving, { west_corridor: false })
  assert.equal(moving.walked, 2.25)
  const cleared = advance({ ...moving, index: 0, progress: 0, legs: [clearance.prefix] }, 100, { west_corridor: false })
  assert.equal(cleared.walked, 3.5)
  assert.equal(advance({ ...onEdge(elevator, 0), walked: 3.5 }, 10, {}).walked, 3.5)
})

test('an entrance closure behind the visitor leaves the verified itinerary alone', () => {
  const gate = { from: 'entrance', to: 'south', gate: 'main_entry', distance: 6.1, walking_distance: 6.1 }
  const next = { ...corridor, from: 'south', to: 'west_south', walking_distance: 6 }
  const legs = [gate, next].map(edge => ({ edge, from: 0, to: 1 }))
  const motion = { ...atNode('south', 'entrance'), index: 1, legs, walked: 6.1 }
  const affected = changedFixtures({}, { main_entry: false })
  assert.deepEqual(affected, ['main_entry'])
  const assessment = { failures: [{ last_use: 1, checks: [
    { index: 0, recovery_features: ['main_entry'] },
    { index: 1, recovery_features: ['east_lift'] },
  ] }] }
  assert.equal(disruptionEffect(motion, affected, assessment, 0), 'none')
  assert.equal(disruptionEffect(motion, ['east_lift'], assessment, 0), 'fallback')
  assert.equal(disruptionEffect(motion, ['west_corridor'], assessment, 0), 'primary')
  assert.equal(disruptionEffect({ ...motion, index: 0 }, affected, assessment, 0), 'primary')
  assert.equal(remainingItinerary(motion, { main_entry: false }).walked, 6.1)
})


test('evidence controls retain observation history and use a deterministic simulation clock', () => {
  const initial = exampleEvidence()
  const forward = advanceEvidence(initial, 5)
  const observation = { feature_id: 'east_lift', available: false, source: 'Test', observed_at: forward.as_of, valid_for_seconds: 120 }
  const updated = addEvidence(forward, observation)
  assert.equal(Date.parse(updated.as_of) - Date.parse(initial.as_of), 300000)
  assert.equal(updated.observations.length, initial.observations.length + 1)
  assert.equal(updated.monitored.filter(id => id === 'east_lift').length, 1)
})

test('evidence edits distinguish material losses and reopening from clock-only updates', () => {
  const before = { as_of: '2026-12-18T12:00:00Z', features: { east_lift: { state: 'verified', observations: [] },
    west_lift: { state: 'stale', observations: [] } } }
  assert.deepEqual(evidenceChanges(before, { ...before, as_of: '2026-12-18T12:05:00Z' }),
    { changed: [], regained: [], lost: [], revised: false })
  const after = { ...before, features: { east_lift: { state: 'conflicting', observations: [] },
    west_lift: { state: 'verified', observations: [] } } }
  const result = evidenceChanges(before, after)
  assert.deepEqual(result.lost, ['east_lift'])
  assert.deepEqual(result.regained, ['west_lift'])
})


test('checkpoint guidance uses distance along the remaining legs and does not confirm a mid-segment estimate', () => {
  const edge = { from: 'south', to: 'west_south', distance: 6 }
  const motion = onEdge(edge, .25)
  motion.legs.push({ edge: corridor, from: 0, to: 1 })
  assert.deepEqual(nextCheckpoint(motion), { node: 'west_ground', metres: 9 })
  assert.equal(atCheckpoint(motion, 'south'), false)
  assert.equal(atCheckpoint(atNode('south'), 'south'), true)
})

test('a terminal rest cannot reset walking distance until the scheduled time actually elapses', () => {
  const motion = { ...atNode('west_bench_approach', 'south'), walked: 11.4,
    rests: [{ node: 'west_bench_approach', feature: 'west_bench', index: 0, seconds: 45 }] }
  assert.equal(restProgress(motion, 45, { west_bench: false }).walked, 11.4)
  const incomplete = restProgress(motion, 44, {})
  assert.equal(incomplete.walked, 11.4)
  assert.equal(restProgress(incomplete, 1, {}).walked, 0)
})

test('floor labels follow declared building levels and preserve nonstandard names', async () => {
  const { floorName } = await vite.ssrLoadModule('/src/simulation/guidance.ts')
  const floors = [{ id: 2, label: 'Library mezzanine' }, { id: 0, label: 'Street' }, { id: 1, label: 'Studio' }]
  assert.equal(floorName(2, floors), 'Library mezzanine')
  assert.equal(floorName(0, floors), 'Street')
  assert.equal(floorName(7, floors), 'Floor 7')
})
