import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getCurrentAccessToken,
  isTempAuth,
  setAccessToken,
  setTempAccessToken,
  waitForAccessToken,
} from './auth-token'
import { useHistoryStore } from '../stores/historyStore'
import { useUserStore } from '../stores/userStore'
import { useAppSignOut } from './useAppSignOut'

const { workosSignOut } = vi.hoisted(() => ({ workosSignOut: vi.fn() }))

vi.mock('@workos-inc/authkit-react', () => ({
  useAuth: () => ({ signOut: workosSignOut }),
}))

describe('useAppSignOut', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAccessToken('access-token')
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
    useHistoryStore.setState({
      byMode: {
        hearing: [
          {
            id: 'hearing-1',
            title: 'Private hearing',
            bucket: 'today',
            pinned: false,
          },
        ],
        research: [],
        'judge-search': [],
        socratic: [],
      },
    })
  })

  it('clears local authenticated state before ending the WorkOS session', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(['private'], { transcript: 'sensitive' })
    workosSignOut.mockImplementation(() => {
      expect(getCurrentAccessToken()).toBeNull()
      expect(useUserStore.getState().user).toBeNull()
      expect(useHistoryStore.getState().byMode.hearing).toEqual([])
      expect(queryClient.getQueryData(['private'])).toBeUndefined()
    })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useAppSignOut(), { wrapper })

    act(() => result.current())

    expect(workosSignOut).toHaveBeenCalledOnce()
    await expect(
      Promise.race([waitForAccessToken(30_000), Promise.resolve('still waiting')]),
    ).resolves.toBeNull()
  })

  it('ends a temporary outage session locally without touching WorkOS', () => {
    const queryClient = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useAppSignOut(), { wrapper })

    act(() => {
      setTempAccessToken('shared-password')
    })
    expect(isTempAuth()).toBe(true)

    act(() => result.current())

    expect(getCurrentAccessToken()).toBeNull()
    expect(isTempAuth()).toBe(false)
    expect(useUserStore.getState().user).toBeNull()
    expect(workosSignOut).not.toHaveBeenCalled()
  })
})
