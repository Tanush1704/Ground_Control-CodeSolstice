import { judgeMode, loadBuilding } from './simulation/building'

async function bootstrap() {
  document.title = 'GroundControl | ' + (judgeMode ? 'Judge Mode' : 'User Mode')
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
    link.href = judgeMode ? '?mode=judge' : './'
    link.textContent = 'Open Grandview Mall'
    root.append(message, link)
  }
}

void bootstrap()
