import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Scenario } from './api'
import { evidenceParameters, useSimulator } from './store'

export function useScenarioData<T>(enabled: boolean, load: (settings: Scenario, signal?: AbortSignal) => Promise<T>) {
  const { start, profile, changes, evidenceVersion } = useSimulator(useShallow(state => ({ start: state.start, profile: state.mobility, changes: state.changes, evidenceVersion: state.evidenceVersion })))
  const [answer, setAnswer] = useState<{ key: string; data: T | null } | null>(null)
  const [retries, setRetries] = useState(0)
  const key = JSON.stringify([start, profile, changes, evidenceVersion, retries])
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    load({ start, profile, changes, ...evidenceParameters(useSimulator.getState()) }, controller.signal).then(data => {
      if (!controller.signal.aborted) setAnswer({ key, data })
    }).catch(() => {
      if (!controller.signal.aborted) setAnswer({ key, data: null })
    })
    return () => controller.abort()
  }, [enabled, start, profile, changes, key, load])
  const current = answer?.key === key ? answer : null
  return { result: current?.data ?? null, error: current?.data === null, loading: enabled && !current, retry: () => setRetries(previous => previous + 1) }
}
