import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../api/client'

/**
 * Blocks a signed-in account whose access has been revoked.
 *
 * Not a waitlist gate despite the history: WorkOS AuthKit's waitlist gates
 * *signup*, so an unapproved entry is not a user and never obtains a session.
 * Nobody waiting for admission can reach this screen. It renders only when a
 * stored profile has `approved` explicitly set false — the app-side suspension
 * switch — which is why the copy talks about access being turned off rather
 * than about a queue.
 */
export function AccountAccessGate({ children }: { children: React.ReactNode }) {
  const profile = useQuery({
    queryKey: ['user-state'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/user-state/me')
      if (error) throw error
      return data
    },
  })

  if (profile.isLoading) {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center" role="status" aria-live="polite">
        <p className="hearing-body-secondary text-muted">Checking account access…</p>
      </div>
    )
  }

  if (profile.isError) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 py-16 text-center">
        <p className="hearing-body-secondary text-danger" role="alert">
          Could not verify account access.
        </p>
        <button
          type="button"
          onClick={() => void profile.refetch()}
          className="hearing-body-secondary inline-flex min-h-11 items-center justify-center rounded-lg border border-field-border px-5 py-2.5 transition hover:bg-rail"
        >
          Try again
        </button>
      </div>
    )
  }

  const approved = profile.data?.user.approved ?? true
  if (approved) return children

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-16 text-center">
      <h1 className="font-display text-3xl text-ink">Account access is turned off</h1>
      <p className="hearing-body">
        You are signed in, but access to The Bench has been suspended for this account. Get in touch
        if you think that is a mistake.
      </p>
    </div>
  )
}
