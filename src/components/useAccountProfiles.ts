import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountError, accountRequest, type AccountMobility, type Session } from './account-api'

export type SavedProfile = { id: number; name: string; mobility: AccountMobility }
type Collection = { profiles: SavedProfile[]; active_id: number | null }

export function useAccountProfiles(session: Session | null, refreshSession: () => void, announce: () => void) {
  const token = session?.csrf_token
  const [snapshot, setSnapshot] = useState<{ token: string; data: Collection }>()
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const reading = useRef<AbortController | null>(null)
  const writing = useRef<AbortController | null>(null)
  const reloadAfterWrite = useRef(false)

  const reload = useCallback(() => {
    if (!token) return
    if (writing.current) {
      reloadAfterWrite.current = true
      return
    }
    reading.current?.abort()
    const controller = new AbortController()
    reading.current = controller
    setLoading(true)
    setLoadError('')
    void accountRequest<Collection>('profiles', {
      signal: controller.signal, headers: { 'X-CSRF-Token': token },
    }).then(data => {
      if (!controller.signal.aborted) setSnapshot({ token, data })
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error instanceof AccountError && [401, 403].includes(error.status)) refreshSession()
      setLoadError('Could not load your mobility profiles. Try again.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
  }, [token, refreshSession])

  useEffect(() => {
    setSnapshot(undefined)
    setLoadError('')
    setActionError('')
    setBusy(false)
    setLoading(false)
    reload()
    return () => {
      // Detach before aborting so the next session can issue its initial read immediately.
      const request = writing.current
      writing.current = null
      reloadAfterWrite.current = false
      request?.abort()
      reading.current?.abort()
    }
  }, [reload])

  async function change(path: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: object) {
    if (!token || writing.current) return false
    reading.current?.abort()
    setLoading(false)
    setLoadError('')
    setActionError('')
    const controller = new AbortController()
    writing.current = controller
    setBusy(true)
    try {
      const data = await accountRequest<Collection>('profiles' + path, {
        signal: controller.signal, method,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (controller.signal.aborted) return false
      setSnapshot({ token, data })
      announce()
      return true
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof AccountError && [401, 403].includes(error.status)) refreshSession()
        setActionError(error instanceof AccountError ? error.message : 'Could not update your mobility profiles. Try again.')
      }
      return false
    } finally {
      if (writing.current === controller) {
        writing.current = null
        setBusy(false)
        if (reloadAfterWrite.current) {
          reloadAfterWrite.current = false
          reload()
        }
      }
    }
  }

  return {
    collection: snapshot?.token === token ? snapshot?.data : undefined,
    busy, loading, loadError, actionError, reload, change,
    clearError: () => setActionError(''),
  }
}

export type AccountProfiles = ReturnType<typeof useAccountProfiles>
