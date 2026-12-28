import { useRef } from 'react'
import { saveCommunityReport } from './api'
import type { ReportDraft } from './community'
import { useSimulator } from './store'

export function useCommunitySubmission() {
  // Keep the original observation time after a failed response so a retry is idempotent.
  const attempt = useRef<{ key: string; observed_at: string } | null>(null)

  async function save(report: ReportDraft) {
    const key = JSON.stringify(report)
    if (attempt.current?.key !== key) attempt.current = { key, observed_at: new Date().toISOString() }
    const result = await saveCommunityReport({ ...report, observed_at: attempt.current.observed_at })
    attempt.current = null
    const state = useSimulator.getState()
    state.selectCommunity(report.feature_id)
    void state.refreshCommunity()
    return result
  }

  return { save, clear: () => { attempt.current = null } }
}
