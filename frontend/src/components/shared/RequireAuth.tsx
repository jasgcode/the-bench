import type { ReactNode } from 'react'
import { useAuth } from '@workos-inc/authkit-react'
import { isTempAuth } from '../../lib/auth-token'
import { useUserStore } from '../../stores/userStore'
import { SignInChoices } from './SignInChoices'

/**
 * Gates a protected subtree on authentication — WorkOS, or the temporary
 * shared-password session while the outage fallback is configured.
 *
 * Temporary outage behavior: instead of auto-redirecting straight to WorkOS
 * (unreachable while their side is down), signed-out users get an explicit
 * choice between WorkOS sign-in and the shared password. Revert to
 * auto-redirect when the temp auth is removed.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { isLoading, user } = useAuth()
  const storeUser = useUserStore((s) => s.user)

  if (!isLoading && (user || (storeUser && isTempAuth()))) {
    return <>{children}</>
  }

  if (isLoading) {
    return <div className="grid min-h-svh place-items-center bg-bg text-muted">Loading…</div>
  }

  return (
    <div className="grid min-h-svh place-items-center bg-bg px-6 py-12">
      <SignInChoices />
    </div>
  )
}
