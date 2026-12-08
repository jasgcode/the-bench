import { create } from 'zustand'
import { apiClient } from '../api/client'
import type { components } from '../api/types'

export type Plan = 'bench-free' | 'bench-pro' | 'bench-team'

type UserStateResponse = components['schemas']['UserStateResponse']
type CloudStateStatus = components['schemas']['CloudStateStatus']

const PLAN_LABELS: Record<Plan, string> = {
  'bench-free': 'Bench Free',
  'bench-pro': 'Bench Pro',
  'bench-team': 'Bench Team',
}

export const ALPHA_TESTER_ROLE = 'Alpha Tester'

export interface CurrentUser {
  id: string
  email: string
  displayName: string
  initials: string
  plan: Plan
  planLabel: string
  roleLabel: string
  joinedAt: string
}

type HydrationStatus = 'idle' | 'loading' | 'ready' | 'error'

interface UserState {
  user: CurrentUser | null
  /** Last server-confirmed profile. Optimistic edits live on `user` until a
   *  response promotes them; failures roll back to this, never to a phantom. */
  confirmedUser: CurrentUser | null
  cloud: CloudStateStatus | null
  hydrationStatus: HydrationStatus
  error: string | null
  hydrateUser: () => Promise<void>
  signInFromWorkos: (user: CurrentUser) => void
  signIn: (user: CurrentUser) => void
  signOut: () => void
  updateProfile: (patch: Pick<CurrentUser, 'displayName'>) => void
}

export const useUserStore = create<UserState>((set, get) => ({
  user: null,
  confirmedUser: null,
  cloud: null,
  hydrationStatus: 'idle',
  error: null,
  hydrateUser: async () => {
    if (get().hydrationStatus === 'loading') return
    set({ hydrationStatus: 'loading', error: null })
    const { data, error } = await apiClient.GET('/api/user-state/me')
    if (error) {
      set({ hydrationStatus: 'error', error: formatApiError(error) })
      return
    }
    applyUserStateResponse(data, set)
  },
  signInFromWorkos: (user) =>
    set({ user, confirmedUser: user, hydrationStatus: 'ready', error: null }),
  signIn: (user) => set({ user, confirmedUser: user, hydrationStatus: 'ready', error: null }),
  signOut: () => set({ user: null, confirmedUser: null }),
  updateProfile: (patch) => {
    const previous = get().user
    if (!previous) return
    const next = normalizeUser({ ...previous, ...patch })
    set({ user: next })
    if (!shouldPersistProfile(patch)) return
    persistUserPatch(patch, set)
  },
}))

function applyUserStateResponse(
  response: UserStateResponse,
  set: (state: Partial<UserState>) => void,
) {
  const confirmed = normalizeUser(response.user)
  set({
    user: confirmed,
    confirmedUser: confirmed,
    cloud: response.cloud,
    hydrationStatus: 'ready',
    error: null,
  })
}

/**
 * Decide whether a profile edit is worth sending to the server.
 *
 * SettingsView calls updateProfile on every keystroke, so this runs per
 * character. The backend's UserStateUpdate declares displayName with
 * min_length=1 and extra="forbid", so an empty string is a 422, which is what
 * a user backspacing their name to retype it produced.
 *
 * An empty field is treated as a transient state on the way to a new value,
 * not a request to clear the name. The backend has no representation for "no
 * display name", so honouring the clear would mean inventing one. Local state
 * is already updated before this runs, so the field stays responsive; the
 * server simply keeps the last value it accepted.
 */
function shouldPersistProfile(patch: Pick<CurrentUser, 'displayName'>): boolean {
  return patch.displayName.trim().length > 0
}

// Profile writes are serialized: the next PUT is not sent until the previous
// one settles. That guarantees the server commits edits in the order they were
// made and a late response can never overwrite a newer local edit.
//
// Every edit is sent, deliberately. SettingsView calls updateProfile per
// keystroke, so a rename costs one PUT per character. Coalescing to the newest
// pending edit would cut that to two, but both updateProfile calls in a burst
// run synchronously before any queued drain, so the collapse reaches back and
// swallows edits this contract promises to deliver in order. Changing it means
// changing that promise, not just this function.
let profileWrite: Promise<void> = Promise.resolve()

function persistUserPatch(
  patch: Pick<CurrentUser, 'displayName'>,
  set: (state: Partial<UserState>) => void,
) {
  profileWrite = profileWrite
    .catch(() => undefined)
    .then(() => sendProfilePatch(patch, set))
    .catch((error: unknown) => {
      console.warn('[user] profile persistence failed', error)
      rollbackProfile(set, 'Could not save your profile.')
    })
}

async function sendProfilePatch(
  patch: Pick<CurrentUser, 'displayName'>,
  set: (state: Partial<UserState>) => void,
) {
  const { data, error } = await apiClient.PUT('/api/user-state/me', { body: patch })
  if (error) {
    rollbackProfile(set, formatApiError(error))
    return
  }
  applyUserStateResponse(data, set)
}

function rollbackProfile(set: (state: Partial<UserState>) => void, message: string) {
  const confirmed = useUserStore.getState().confirmedUser
  if (confirmed) set({ user: confirmed, error: message })
  else set({ error: message })
}

function normalizeUser(user: components['schemas']['CurrentUser'] | CurrentUser): CurrentUser {
  const plan = isPlan(user.plan) ? user.plan : 'bench-free'
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    initials: computeInitials(user.displayName),
    plan,
    planLabel: PLAN_LABELS[plan],
    roleLabel: ALPHA_TESTER_ROLE,
    joinedAt: user.joinedAt,
  }
}

function isPlan(value: string): value is Plan {
  return value === 'bench-free' || value === 'bench-pro' || value === 'bench-team'
}

function formatApiError(error: unknown): string {
  if (error && typeof error === 'object' && 'detail' in error) {
    const detail = (error as { detail?: unknown }).detail
    if (typeof detail === 'string') return detail
  }
  return 'Could not load cloud user state.'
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
