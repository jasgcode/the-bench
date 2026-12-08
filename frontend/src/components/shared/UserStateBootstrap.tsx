import { useEffect } from 'react'
import { useUserStore } from '../../stores/userStore'
import { getCurrentAccessToken } from '../../lib/auth-token'

export function UserStateBootstrap() {
  const hydrateUser = useUserStore((s) => s.hydrateUser)

  useEffect(() => {
    // Only hydrate eagerly if a token is already present; otherwise AuthBootstrap
    // drives hydration once the WorkOS access token lands (avoids a 401 on load).
    if (getCurrentAccessToken()) void hydrateUser()
  }, [hydrateUser])

  return null
}
