import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { apiClient } from './client'
import { markAuthUnavailable, resetAuthPhaseForTests, setAccessToken } from '../lib/auth-token'

function captureFetch() {
  const calls: Request[] = []
  const stub = vi.fn(async (input: Request) => {
    calls.push(input)
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', stub)
  return calls
}

beforeEach(() => resetAuthPhaseForTests())
afterEach(() => {
  vi.unstubAllGlobals()
  resetAuthPhaseForTests()
})

describe('apiClient auth header', () => {
  it('attaches a token that only arrives after the request starts', async () => {
    // The bug this covers: queries mount with the app and used to read the
    // token synchronously, losing the race with AuthBootstrap's first refresh.
    // The backend logged "Auth rejected: no Bearer credentials on request" and
    // answered 401 to a user who was in fact signed in.
    const calls = captureFetch()

    const pending = apiClient.GET('/api/user-state/me')
    setAccessToken('tok-late')
    await pending

    expect(calls).toHaveLength(1)
    expect(calls[0]?.headers.get('Authorization')).toBe('Bearer tok-late')
  })

  it('uses a token that is already present', async () => {
    const calls = captureFetch()
    setAccessToken('tok-early')

    await apiClient.GET('/api/user-state/me')

    expect(calls[0]?.headers.get('Authorization')).toBe('Bearer tok-early')
  })

  it('sends unauthenticated without stalling once the handshake settles anonymous', async () => {
    const calls = captureFetch()
    markAuthUnavailable()

    const started = Date.now()
    await apiClient.GET('/api/features')

    expect(calls[0]?.headers.get('Authorization')).toBeNull()
    expect(Date.now() - started).toBeLessThan(1_000)
  })
})
