import { Link } from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { useState, type ReactNode } from 'react'
import { isTempAuth } from '../../../lib/auth-token'
import { useHistoryStore } from '../../../stores/historyStore'
import { useUserStore } from '../../../stores/userStore'

export function StartHearingLink({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const createDraft = useHistoryStore((state) => state.createDraft)
  const { user } = useAuth()
  // Temporary outage session has no WorkOS user but may still start hearings.
  const storeUser = useUserStore((state) => state.user)
  const signedIn = Boolean(user || (storeUser && isTempAuth()))
  const [id] = useState(() => createRouteId())

  return (
    <Link
      to="/hearing/$id"
      params={{ id }}
      className={className}
      onClick={() => {
        if (signedIn) createDraft('hearing', id)
      }}
    >
      {children}
    </Link>
  )
}

function createRouteId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `hearing-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
