import type { Mobility } from '../simulation/mobility'

export type Session = { email: string; expires_at: number; csrf_token: string }
export type AccountMobility = Mobility & { custom?: true }

export class AccountError extends Error {
  constructor(readonly status: number, detail: string) { super(detail) }
}

export async function accountRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api/account/' + path, {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-GroundControl-Request': 'account', ...options.headers },
  })
  if (response.status === 204) return undefined as T
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new AccountError(response.status, typeof body?.detail === 'string' ? body.detail : 'Account service is unavailable. Try again.')
  }
  return response.json()
}
