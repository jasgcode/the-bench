import createClient from 'openapi-fetch'
import type { paths } from './types'
import { waitForAccessToken } from '../lib/auth-token'

export const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export const apiClient = createClient<paths>({
  baseUrl: apiBaseUrl,
  // Awaits the token rather than reading it synchronously. Every query that
  // mounts with the app used to race AuthBootstrap's first refresh and go out
  // with no Authorization header at all, which the backend logs as "Auth
  // rejected: no Bearer credentials on request" and answers 401 — for a user
  // who is signed in. waitForAccessToken returns null immediately once the
  // handshake has settled without a session, so public endpoints and
  // signed-out visitors are not stalled behind the timeout.
  fetch: async (input: Request) => {
    const token = await waitForAccessToken()
    if (!token) return fetch(input)
    const headers = new Headers(input.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return fetch(new Request(input, { headers }))
  },
})
