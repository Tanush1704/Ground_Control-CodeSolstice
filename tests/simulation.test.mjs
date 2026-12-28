import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
})
after(() => vite.close())

const { advance, atNode, handoff, legDistance, rawProgress, motionFloor, motionPosition, plannedStatus } = await vite.ssrLoadModule('/src/simulation/motion.ts')
const { liftDoorOffset, makeFloor } = await vite.ssrLoadModule('/src/simulation/geometry.ts')
const { mall, nodes, profiles } = await vite.ssrLoadModule('/src/simulation/mall.ts')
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
  assert.equal(liftDoorOffset(0, -1, true, false, false).displacement, .41)
  assert.equal(liftDoorOffset(0, -1, true, true, false).displacement, 1.18)
  assert.deepEqual(liftDoorOffset(0, -1.32, true, false, true), { displacement: 1.18, immediate: true })
  assert.equal(liftDoorOffset(0, -1.32, false, true, false).displacement, .41)
  assert.equal(liftDoorOffset(1.2, -1.32, true, true, false).displacement, .41)
})
