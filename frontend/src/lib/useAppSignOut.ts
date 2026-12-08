import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@workos-inc/authkit-react'
import { useHistoryStore } from '../stores/historyStore'
import { useUserStore } from '../stores/userStore'
import { isTempAuth, markAuthUnavailable } from './auth-token'

export function useAppSignOut() {
  const queryClient = useQueryClient()
  const workosSignOut = useAuth().signOut

  return () => {
    const wasTemp = isTempAuth()
    markAuthUnavailable()
    useUserStore.getState().signOut()
    useHistoryStore.getState().clear()
    queryClient.clear()
    // Temporary outage session: there is no WorkOS session to end — calling
    // through would bounce the user to the (down) WorkOS logout.
    if (!wasTemp) void workosSignOut()
  }
}
