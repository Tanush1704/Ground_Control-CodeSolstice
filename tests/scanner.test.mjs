import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
})
after(() => vite.close())

const { detectNotice, reviewedEvidence } = await vite.ssrLoadModule('/src/scanner/review.ts')
const { samples, scoreSample } = await vite.ssrLoadModule('/src/scanner/samples.ts')

test('supported English notices match OCR text without making a safety claim', () => {
  for (const [text, expected] of [
    ['WEST ELEVATOR\nOUT OF SERVICE.', 'Out of service'],
    ['Lift is closed', 'Elevator closed'],
    ['Under\nMaintenance', 'Under maintenance'],
    ['ENTRANCE CLOSED', 'Entrance closed'],
    ['Temporary obstruction', 'Temporary obstruction'],
  ]) assert.equal(detectNotice(text), expected)
})

test('ambiguous, irrelevant, negated, and future text require review', () => {
  for (const text of ['Maintenance office', 'Elevators this way', 'Elevator not closed', 'Elevator closed tomorrow',
    'No longer out of service', 'Out of service if power fails', 'Entrance closed. West elevator closed.', '']) {
    assert.equal(detectNotice(text), null, text)
  }
})

test('only explicit review at a matching landmark creates a scoped disruption report', () => {
  const reviewed = { landmark: 'west_ground', feature: 'west_lift', kind: 'notice', input: 'camera', minutes: 15, confirmed: true }
  const time = '2026-12-18T12:00:00.000Z'
  assert.equal(reviewedEvidence(null, { ...reviewed, confirmed: false }, time), null)
  assert.equal(reviewedEvidence(null, { ...reviewed, landmark: 'east_ground' }, time), null)
  assert.equal(reviewedEvidence(null, { ...reviewed, minutes: 999 }, time), null)
  const original = { as_of: time, monitored: ['east_lift'], observations: [] }
  const report = reviewedEvidence(original, reviewed, '2026-12-19T13:00:00Z')
  assert.deepEqual(report.monitored, ['east_lift', 'west_lift'])
  assert.equal(report.observations[0].available, false)
  assert.equal(report.observations[0].observed_at, time)
  assert.equal(report.observations[0].valid_for_seconds, 900)
  assert.deepEqual(report.observations[0].scanner, { landmark_id: 'west_ground', input: 'camera', kind: 'notice' })
  assert.equal(original.observations.length, 0)
})

test('sample evaluation separates labels missed, extra labels, and an unavailable detector', () => {
  const sample = samples.find(item => item.id === 'chair')
  const base = { text: 'out of service', ocrMs: 100, detectionMs: 40, elapsedMs: 110 }
  const evaluated = scoreSample(sample, { ...base, objects: ['chair', 'suitcase'] })
  assert.deepEqual(evaluated.notices.extra, ['Out of service'])
  assert.deepEqual(evaluated.objects, { matched: ['chair'], missed: ['potted plant'], extra: ['suitcase'] })
  assert.equal(scoreSample(sample, { ...base, objects: null }).objects, null)
})
