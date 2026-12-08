import { useAuth } from '@workos-inc/authkit-react'
import { TempLoginForm } from './TempLoginForm'
import { useAuthConfig } from '../../api/hooks/useAuthConfig'

/**
 * Shared WorkOS-or-temporary-password choice card. While the backend marks
 * WorkOS unavailable (`WORKOS_AVAILABLE=false`) the dead WorkOS button is
 * replaced with an outage note and the shared password leads. Revert to
 * WorkOS-only when the temp auth is removed.
 */
export function SignInChoices({ onAuthenticated }: { onAuthenticated?: () => void }) {
  const { signIn } = useAuth()
  const authConfig = useAuthConfig()
  const workosDown = authConfig.data?.workosAvailable === false

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-5 rounded-lg border border-ink/15 bg-rail p-8 text-center">
      <div className="flex flex-col gap-1">
        <span className="font-display text-lg text-ink">Sign in to The Bench</span>
        <span className="text-[13px] text-muted">
          {workosDown
            ? 'WorkOS sign-in is temporarily unavailable. Use the shared password.'
            : 'Use your account, or the shared password while sign-in is degraded.'}
        </span>
      </div>
      {workosDown ? null : (
        <>
          <button
            type="button"
            onClick={() => void signIn()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-[6px] bg-ink px-5 py-2.5 text-[14px] text-bg transition-colors hover:bg-purple-700"
          >
            Sign in with WorkOS
          </button>
          <div className="flex w-full items-center gap-3 text-muted" aria-hidden="true">
            <span className="h-px flex-1 bg-ink/15" />
            <span className="font-display text-[10.5px] uppercase tracking-[0.14em]">or</span>
            <span className="h-px flex-1 bg-ink/15" />
          </div>
        </>
      )}
      <TempLoginForm onSuccess={onAuthenticated} />
    </div>
  )
}
