import { afterEach, describe, expect, it, vi } from 'vitest'

import { getCurrentAccessToken, resetAuthPhaseForTests, setAccessToken } from './auth-token'
import { recoverExpiredAuthSession } from './auth-recovery'
import { useUserStore } from '../stores/userStore'

afterEach(() => resetAuthPhaseForTests())

describe('WorkOS refresh recovery', () => {
  it('clears the stale bearer and starts a fresh sign-in', () => {
    setAccessToken('expired-token')
    const signIn = vi.fn()

    recoverExpiredAuthSession({ signIn })

    expect(getCurrentAccessToken()).toBeNull()
    expect(signIn).toHaveBeenCalledOnce()
  })

  it('reloads into a clean auth bootstrap if hosted sign-in cannot start', async () => {
    setAccessToken('expired-token')
    useUserStore.setState({
      user: {
        id: 'user-1',
        email: 'counsel@example.com',
        displayName: 'Counsel One',
        initials: 'CO',
        plan: 'bench-pro',
        planLabel: 'Bench Pro',
        roleLabel: 'Alpha Tester',
        joinedAt: '2026-01-01T00:00:00Z',
      },
    })
    const signIn = vi.fn().mockRejectedValue(new Error('authorization URL failed'))
    const reload = vi.fn()

    recoverExpiredAuthSession({ signIn }, { reload })
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())

    expect(getCurrentAccessToken()).toBeNull()
    expect(useUserStore.getState().user).toBeNull()
  })
})
