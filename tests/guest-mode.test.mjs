import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
})
after(() => vite.close())

const { canonicalGuestUrl, guestModePath, isGuestSearch } = await vite.ssrLoadModule('/src/simulation/guestMode.ts')

test('the guest link and both historical links select the unauthenticated simulator', () => {
  for (const search of [guestModePath, '?mode=judge', '?mode=demo&building=academic']) {
    assert.equal(isGuestSearch(search), true, search)
  }
  for (const search of ['', '?building=academic', '?mode=account', '?mode=unknown']) {
    assert.equal(isGuestSearch(search), false, search)
  }
})

test('legacy guest links keep building, editor parameters and fragment without changing the original URL', () => {
  for (const mode of ['judge', 'demo']) {
    const original = new URL(`https://example.test/app/?building=academic&mode=${mode}&editor=1#journey-map`)
    const canonical = canonicalGuestUrl(original)
    assert.equal(canonical.href, 'https://example.test/app/?building=academic&mode=guest&editor=1#journey-map')
    assert.equal(original.searchParams.get('mode'), mode)
  }
})

test('an already canonical guest URL and an account URL require no replacement', () => {
  for (const search of ['', guestModePath, '?mode=account']) {
    assert.equal(canonicalGuestUrl(new URL(`https://example.test/${search}`)), null)
  }
})
