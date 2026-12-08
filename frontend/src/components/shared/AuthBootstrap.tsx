import { useEffect, useRef } from 'react'
import { useAuth } from '@workos-inc/authkit-react'
import { isTempAuth, markAuthUnavailable, setAccessToken } from '../../lib/auth-token'
import { ALPHA_TESTER_ROLE, useUserStore } from '../../stores/userStore'
import { useHistoryStore } from '../../stores/historyStore'

export function AuthBootstrap() {
  const { isLoading, user, getAccessToken } = useAuth()
  const signInFromWorkos = useUserStore((s) => s.signInFromWorkos)
  const signOut = useUserStore((s) => s.signOut)
  const prevUserIdRef = useRef<string | null>(null)
  // Cloud state is hydrated once per authenticated user id, after the access token
  // is available, never before, or requests go out unauthenticated and 401.
  const hydratedUserIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (isLoading) return
    // Temporary outage session: leave the shared-password token and its
    // hydrated stores alone — WorkOS reports signed-out while it is down.
    if (isTempAuth()) return

    if (user) {
      if (prevUserIdRef.current && prevUserIdRef.current !== user.id) {
        useHistoryStore.getState().clear()
        hydratedUserIdRef.current = null
      }
      signInFromWorkos({
        id: user.id,
        email: user.email ?? '',
        displayName: user.firstName
          ? `${user.firstName} ${user.lastName ?? ''}`.trim()
          : (user.email ?? 'User'),
        initials: computeInitials(user.firstName ?? user.email ?? ''),
        plan: 'bench-pro' as const,
        planLabel: 'Bench Pro',
        roleLabel: ALPHA_TESTER_ROLE,
        joinedAt: user.createdAt ?? new Date().toISOString(),
      })
      prevUserIdRef.current = user.id
    } else if (prevUserIdRef.current) {
      signOut()
      useHistoryStore.getState().clear()
      prevUserIdRef.current = null
      hydratedUserIdRef.current = null
    }
  }, [isLoading, user, signInFromWorkos, signOut])

  useEffect(() => {
    // While the temporary shared-password session is active, WorkOS refresh
    // must not overwrite it (their side is down; refresh would clear it).
    // Re-checked per tick: the temp session can start after this effect
    // mounted, and the running interval must never clobber it.
    if (isTempAuth()) return
    let active = true

    // Both arms have to settle the auth phase, not just the success arm. The
    // API client waits for this handshake before sending, so a refresh that
    // resolves empty or rejects must say so explicitly — otherwise every
    // request from a signed-out visitor sits until the 5s timeout.
    const refresh = () => {
      if (isTempAuth()) return Promise.resolve()
      return getAccessToken()
        .then((token) => {
          if (!active || isTempAuth()) return
          if (!token) {
            markAuthUnavailable()
            return
          }
          setAccessToken(token)
          const userId = user?.id ?? null
          if (userId && hydratedUserIdRef.current !== userId) {
            hydratedUserIdRef.current = userId
            void useUserStore.getState().hydrateUser()
            void useHistoryStore.getState().hydrate()
          }
        })
        .catch(() => {
          if (active && !isTempAuth()) markAuthUnavailable()
        })
    }

    void refresh()
    const interval = setInterval(() => void refresh(), 60_000)

    return () => {
      active = false
      clearInterval(interval)
    }
  }, [getAccessToken, user?.id])

  return null
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const first = parts[0]
  if (!first) return ''
  if (parts.length === 1) return first.slice(0, 2).toUpperCase()
  const last = parts[parts.length - 1]
  if (!last) return first.charAt(0).toUpperCase()
  return (first.charAt(0) + last.charAt(0)).toUpperCase()
}
