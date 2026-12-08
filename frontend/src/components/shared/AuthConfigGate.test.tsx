import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthConfigGate } from './AuthConfigGate'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('AuthConfigGate', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('asks to start uvicorn when the API is down, without mentioning WorkOS', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'))

    render(<AuthConfigGate>{() => <div>signed in</div>}</AuthConfigGate>)

    expect(await screen.findByText(/api is not running/i)).toBeInTheDocument()
    expect(screen.getByText(/uv run uvicorn main:app --reload/)).toBeInTheDocument()
    expect(screen.getByText(/tools\/dev\.sh/)).toBeInTheDocument()
    expect(screen.queryByText(/WORKOS_CLIENT_ID/)).not.toBeInTheDocument()
    expect(screen.queryByText(/signed in/)).not.toBeInTheDocument()
  })

  it('mentions WORKOS_CLIENT_ID only when the API is up but the id is empty', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ clientId: '' }))

    render(<AuthConfigGate>{() => <div>signed in</div>}</AuthConfigGate>)

    expect(await screen.findByText(/WORKOS_CLIENT_ID/)).toBeInTheDocument()
    expect(screen.queryByText(/api is not running/i)).not.toBeInTheDocument()
  })

  it('mounts without a client id when the server runs password-only', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ clientId: '', workosAvailable: false }))

    render(<AuthConfigGate>{() => <div>signed in</div>}</AuthConfigGate>)

    expect(await screen.findByText(/signed in/)).toBeInTheDocument()
    expect(screen.queryByText(/WORKOS_CLIENT_ID/)).not.toBeInTheDocument()
  })

  it('retries until the API answers with a client id', async () => {
    vi.useFakeTimers()
    vi.mocked(fetch)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ clientId: 'client_test' }))

    render(<AuthConfigGate>{(clientId) => <div>ready {clientId}</div>}</AuthConfigGate>)

    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByText(/api is not running/i)).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
      await Promise.resolve()
    })

    expect(screen.getByText('ready client_test')).toBeInTheDocument()
  })
})
