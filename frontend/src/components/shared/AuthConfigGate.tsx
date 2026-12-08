import { useEffect, useState, type ReactNode } from 'react'
import { apiBaseUrl } from '../../api/client'

const FETCH_MS = 2500
const RETRY_MS = 2000
const PASSWORD_ONLY_CLIENT_ID = 'client_password_only'

type GateState =
  | { kind: 'loading' }
  | { kind: 'waiting_for_backend' }
  | { kind: 'missing_client_id' }
  | { kind: 'ready'; clientId: string }

function isConfigPayload(value: unknown): value is { clientId: string } {
  if (typeof value !== 'object' || value === null) return false
  if (!('clientId' in value)) return false
  return typeof value.clientId === 'string'
}

async function fetchAuthConfig(
  signal: AbortSignal,
): Promise<Exclude<GateState, { kind: 'loading' }>> {
  try {
    const response = await fetch(`${apiBaseUrl}/api/auth/config`, { signal })
    if (!response.ok) return { kind: 'waiting_for_backend' }
    const payload: unknown = await response.json()
    if (!isConfigPayload(payload)) return { kind: 'waiting_for_backend' }
    const clientId = payload.clientId.trim()
    if (clientId) return { kind: 'ready', clientId }
    // Password-only mode (WORKOS_AVAILABLE=false): AuthKit still mounts, but
    // sign-in goes through the shared password, so no real client id is needed.
    const passwordOnly = 'workosAvailable' in payload && payload.workosAvailable === false
    return passwordOnly
      ? { kind: 'ready', clientId: PASSWORD_ONLY_CLIENT_ID }
      : { kind: 'missing_client_id' }
  } catch {
    return { kind: 'waiting_for_backend' }
  }
}

export function AuthConfigGate({ children }: { children: (clientId: string) => ReactNode }) {
  const [state, setState] = useState<GateState>({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let abortTimer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const attempt = () => {
      controller = new AbortController()
      abortTimer = setTimeout(() => {
        controller?.abort()
      }, FETCH_MS)
      void fetchAuthConfig(controller.signal).then((next) => {
        if (abortTimer !== undefined) clearTimeout(abortTimer)
        if (cancelled) return
        setState(next)
        if (next.kind !== 'ready') {
          retryTimer = setTimeout(attempt, RETRY_MS)
        }
      })
    }

    attempt()
    return () => {
      cancelled = true
      controller?.abort()
      if (retryTimer !== undefined) clearTimeout(retryTimer)
      if (abortTimer !== undefined) clearTimeout(abortTimer)
    }
  }, [])

  if (state.kind === 'ready') {
    return <>{children(state.clientId)}</>
  }

  if (state.kind === 'missing_client_id') {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-6 text-center text-muted">
        <p className="max-w-md">
          The API is running, but <code className="font-mono">WORKOS_CLIENT_ID</code> is empty in{' '}
          <code className="font-mono">.env</code>. Set it and restart uvicorn.
        </p>
      </div>
    )
  }

  if (state.kind === 'waiting_for_backend') {
    return (
      <div className="grid min-h-screen place-items-center bg-bg px-6 text-center text-muted">
        <div className="max-w-md space-y-3">
          <p>
            The API is not running at <code className="font-mono">{apiBaseUrl}</code>.
          </p>
          <p>
            Start it:
            <br />
            <code className="font-mono text-sm">
              cd backend && uv run uvicorn main:app --reload
            </code>
          </p>
          <p>
            Or from the repo root: <code className="font-mono text-sm">./tools/dev.sh</code>
          </p>
          <p>Retrying.</p>
        </div>
      </div>
    )
  }

  return <div className="grid min-h-screen place-items-center bg-bg text-muted">Loading…</div>
}
