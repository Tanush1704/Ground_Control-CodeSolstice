export const guestModePath = '?mode=guest'

const legacyGuestModes = new Set(['judge', 'demo'])

export function isGuestSearch(search: string) {
  const mode = new URLSearchParams(search).get('mode')
  return mode === 'guest' || (mode !== null && legacyGuestModes.has(mode))
}

export function canonicalGuestUrl(url: URL): URL | null {
  const mode = url.searchParams.get('mode')
  if (mode === null || !legacyGuestModes.has(mode)) return null
  const canonical = new URL(url)
  canonical.searchParams.set('mode', 'guest')
  return canonical
}
