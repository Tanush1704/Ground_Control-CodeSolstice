import { useEffect } from 'react'
import { liveEvidenceExpiry, useSimulator } from './store'

export function useLiveEvidence() {
  useEffect(() => {
    let timer: number | undefined
    let deadline = Infinity
    const poll = () => {
      if (!document.hidden) void useSimulator.getState().refreshCommunity()
    }
    function schedule() {
      const next = liveEvidenceExpiry(useSimulator.getState())
      if (deadline === next) return
      deadline = next
      window.clearTimeout(timer)
      if (Number.isFinite(deadline)) {
        timer = window.setTimeout(() => {
          deadline = Infinity
          useSimulator.getState().expireLiveEvidence()
          poll()
          schedule()
        }, Math.min(2_147_483_647, Math.max(0, deadline - Date.now())))
      }
    }
    const unsubscribe = useSimulator.subscribe((state, previous) => {
      if (state.activeEvidenceSnapshot !== previous.activeEvidenceSnapshot ||
          state.communitySnapshot !== previous.communitySnapshot || state.evidenceSnapshot !== previous.evidenceSnapshot ||
          state.evidence !== previous.evidence || state.personal !== previous.personal) schedule()
    })
    schedule()
    poll()
    const interval = window.setInterval(poll, 30_000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [])
}
