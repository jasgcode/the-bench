/**
 * The access token, held in memory only, plus the phase of the auth handshake.
 *
 * The state exists because "no token right now" is two different situations and
 * the API client has to treat them differently. During the window between app
 * mount and AuthKit's first refresh resolving, a missing token means *not yet*,
 * and firing a request bare gets a 401 for a user who is in fact signed in. Once
 * the handshake settles with no session, it means *never*, and waiting on it
 * would stall every public request behind a timeout.
 */

type AuthState =
  | { kind: 'pending' }
  | { kind: 'authenticated'; token: string }
  | { kind: 'anonymous' }

let _authState: AuthState = { kind: 'pending' }
let _waiters: Array<(token: string | null) => void> = []
// Temporary WorkOS-outage fallback: when true, the stored token is the shared
// password (not a WorkOS JWT) and WorkOS refresh/sign-out must stay out of the
// way. Cleared on sign-out. Remove with the rest of the temp auth.
let _isTempAuth = false

function releaseWaiters(token: string | null) {
  const waiters = _waiters
  _waiters = []
  for (const resolve of waiters) resolve(token)
}

export function setAccessToken(token: string) {
  _authState = { kind: 'authenticated', token }
  releaseWaiters(token)
}

/** Settle the current handshake without a usable authenticated session. */
export function markAuthUnavailable() {
  _isTempAuth = false
  _authState = { kind: 'anonymous' }
  releaseWaiters(null)
}

/** Store the shared outage password as the Bearer token and mark the session temporary. */
export function setTempAccessToken(token: string) {
  _isTempAuth = true
  _authState = { kind: 'authenticated', token }
  releaseWaiters(token)
}

export function getCurrentAccessToken(): string | null {
  return _authState.kind === 'authenticated' ? _authState.token : null
}

/** Test seam. Return the module to its pre-handshake state. */
export function resetAuthPhaseForTests() {
  _isTempAuth = false
  _authState = { kind: 'pending' }
  releaseWaiters(null)
}

export function isTempAuth(): boolean {
  return _isTempAuth && _authState.kind === 'authenticated'
}

/**
 * Resolve with the access token once it is available, or `null` if the
 * handshake has already settled without one (immediately) or `timeoutMs`
 * elapses first.
 */
export function waitForAccessToken(timeoutMs = 5000): Promise<string | null> {
  if (_authState.kind === 'authenticated') return Promise.resolve(_authState.token)
  if (_authState.kind === 'anonymous') return Promise.resolve(null)
  return new Promise((resolve) => {
    let settled = false
    const finish = (token: string | null) => {
      if (settled) return
      settled = true
      resolve(token)
    }
    _waiters.push(finish)
    setTimeout(() => finish(getCurrentAccessToken()), timeoutMs)
  })
}
