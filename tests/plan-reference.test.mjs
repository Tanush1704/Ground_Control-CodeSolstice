import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
})
after(() => vite.close())
const { calibratedScale, referenceScale } = await vite.ssrLoadModule('/src/simulation/planReference.ts')

test('calibration converts a manually marked reference interval to metres per pixel', () => {
  const footprint = { width: 30, depth: 20 }
  const plan = { pixel_width: 1000, pixel_height: 800, metres_per_pixel: null }
  const current = referenceScale(plan, footprint)
  assert.equal(current, .025)
  const next = calibratedScale(current, { x: 2, z: -1 }, { x: 8, z: 7 }, 20)
  assert.equal(referenceScale({ ...plan, metres_per_pixel: next }, footprint), .05)
  assert.throws(() => calibratedScale(current, { x: 0, z: 0 }, { x: 0, z: 0 }, 20))
  assert.throws(() => calibratedScale(current, { x: 0, z: 0 }, { x: 0, z: 2 }, 0))
})
