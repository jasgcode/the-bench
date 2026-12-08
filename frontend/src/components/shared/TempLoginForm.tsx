import { useState, type FormEvent } from 'react'
import { apiClient } from '../../api/client'
import { markAuthUnavailable, setTempAccessToken } from '../../lib/auth-token'
import { useHistoryStore } from '../../stores/historyStore'
import { useUserStore } from '../../stores/userStore'

/**
 * Temporary WorkOS-outage sign-in. Verifies the shared password against the
 * backend (via the existing authenticated user-state endpoint) and, on
 * success, hydrates the same stores the WorkOS flow fills. All sharers land
 * in one shared workspace. Remove with the rest of the temp auth.
 */
export function TempLoginForm({ onSuccess }: { onSuccess?: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy || password.length === 0) return
    setBusy(true)
    setError(null)
    setTempAccessToken(password)
    const { error: verifyError } = await apiClient.GET('/api/user-state/me')
    if (verifyError) {
      markAuthUnavailable()
      setError('That password was not accepted. Check it and try again.')
      setBusy(false)
      return
    }
    await useUserStore.getState().hydrateUser()
    if (!useUserStore.getState().user) {
      markAuthUnavailable()
      setError('Could not load the shared workspace. Try again.')
      setBusy(false)
      return
    }
    void useHistoryStore.getState().hydrate()
    setPassword('')
    setBusy(false)
    onSuccess?.()
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex w-full flex-col gap-2">
      <label
        htmlFor="temp-password"
        className="font-display text-[11px] uppercase tracking-[0.14em] text-muted"
      >
        Temporary outage sign-in
      </label>
      <p className="-mt-1 text-[12px] leading-relaxed text-muted">
        WorkOS is down. Enter the shared password to use the shared workspace.
      </p>
      <div className="flex gap-2">
        <input
          id="temp-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Shared password"
          disabled={busy}
          className="min-w-0 flex-1 rounded-[6px] border border-ink/20 bg-bg px-3 py-2 text-[13.5px] text-ink placeholder:text-muted focus:border-purple-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || password.length === 0}
          className="shrink-0 rounded-[6px] bg-ink px-4 py-2 text-[13px] text-bg transition-colors hover:bg-purple-700 disabled:cursor-not-allowed disabled:bg-muted"
        >
          {busy ? 'Checking…' : 'Enter'}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[12.5px] text-red-700">
          {error}
        </p>
      )}
    </form>
  )
}
