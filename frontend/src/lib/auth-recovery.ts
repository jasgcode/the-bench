import type { ComponentProps } from 'react'
import { AuthKitProvider } from '@workos-inc/authkit-react'

import { isTempAuth, markAuthUnavailable } from './auth-token'
import { useUserStore } from '../stores/userStore'

type RefreshFailureHandler = NonNullable<ComponentProps<typeof AuthKitProvider>['onRefreshFailure']>
type RefreshFailureArgs = Parameters<RefreshFailureHandler>[0]

type Reload = () => void
interface RecoveryOptions {
  reload?: Reload
}

/** Recover a terminal WorkOS refresh failure instead of leaving a stale shell. */
export const recoverExpiredAuthSession = (
  { signIn }: RefreshFailureArgs,
  options: RecoveryOptions = {},
) => {
  // Temporary outage session: there is no WorkOS session to recover — a
  // terminal refresh failure IS the outage, not a stale shell. Leave the
  // shared-password session alone. Remove with the rest of the temp auth.
  if (isTempAuth()) return
  const reload = options.reload ?? (() => window.location.reload())
  markAuthUnavailable()
  useUserStore.getState().signOut()
  try {
    void Promise.resolve(signIn()).catch(reload)
  } catch {
    reload()
  }
}

recoverExpiredAuthSession satisfies RefreshFailureHandler
