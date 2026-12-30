import { guestMode, loadBuilding } from './simulation/building'
import { canonicalGuestUrl, guestModePath } from './simulation/guestMode'

async function bootstrap() {
  const canonical = canonicalGuestUrl(new URL(location.href))
  if (canonical) history.replaceState(history.state, '', canonical)
  document.title = 'GroundControl | ' + (guestMode ? 'Guest Mode' : 'User Mode')
  const root = document.getElementById('root')!
  const id = new URLSearchParams(location.search).get('building') || 'mall'
  try {
    if (id !== 'mall') {
      root.textContent = 'Opening building…'
      await loadBuilding(id)
    }
    await import('./main')
  } catch {
    root.replaceChildren()
    root.setAttribute('role', 'alert')
    const message = document.createElement('p')
    message.textContent = 'The selected building could not be opened. Check the local API or return to the demonstration mall.'
    const link = document.createElement('a')
    link.href = guestMode ? guestModePath : './'
    link.textContent = 'Open Grandview Mall'
    root.append(message, link)
  }
}

void bootstrap()
