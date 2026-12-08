import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiClient } from '../api/client'
import { useUserStore, type CurrentUser } from './userStore'

const { getUserState } = vi.hoisted(() => ({ getUserState: vi.fn() }))

vi.mock('../api/client', () => ({
  apiClient: { GET: getUserState, PUT: vi.fn() },
}))

const mockedPut = vi.mocked(apiClient.PUT)

function ok(displayName: string) {
  return {
    data: {
      user: {
        id: 'user-1',
        email: 'counsel@example.com',
        displayName,
        plan: 'bench-team',
        joinedAt: '2026-01-01T00:00:00Z',
      },
      cloud: null,
    },
    error: undefined,
    response: new Response(),
  }
}

function optimisticUser(displayName: string): CurrentUser {
  return {
    id: 'user-1',
    email: 'counsel@example.com',
    displayName,
    initials: 'CO',
    plan: 'bench-team',
    planLabel: 'Bench Team',
    roleLabel: 'Alpha Tester',
    joinedAt: '2026-01-01T00:00:00Z',
  }
}

async function flush(times = 20) {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve()
  }
}

describe('updateProfile write serialization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useUserStore.setState({
      user: optimisticUser('Avery'),
      confirmedUser: optimisticUser('Avery'),
      cloud: null,
      hydrationStatus: 'ready',
      error: null,
    })
  })

  it('sends the second PUT only after the first settles and lands on the newest edit', async () => {
    let resolvePut1: (value: unknown) => void = () => {}
    mockedPut.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePut1 = resolve
        }) as never,
    )
    mockedPut.mockResolvedValueOnce(ok('Beta') as never)

    useUserStore.getState().updateProfile({ displayName: 'Alpha' })
    useUserStore.getState().updateProfile({ displayName: 'Beta' })
    expect(useUserStore.getState().user?.displayName).toBe('Beta')

    await flush()
    // The second edit must not go on the wire while the first is in flight —
    // that ordering is what keeps the server from committing them backwards.
    expect(mockedPut).toHaveBeenCalledTimes(1)
    expect(mockedPut.mock.calls[0]?.[1]).toMatchObject({ body: { displayName: 'Alpha' } })

    resolvePut1(ok('Alpha'))
    await flush()
    expect(mockedPut).toHaveBeenCalledTimes(2)
    expect(mockedPut.mock.calls[1]?.[1]).toMatchObject({ body: { displayName: 'Beta' } })

    await flush()
    expect(useUserStore.getState().user?.displayName).toBe('Beta')
  })

  it('a failed edit rolls back to the last server-confirmed state', async () => {
    mockedPut.mockResolvedValueOnce({
      data: undefined,
      error: { detail: 'Cosmos unavailable' },
      response: new Response(),
    } as never)

    useUserStore.getState().updateProfile({ displayName: 'Alpha' })
    await flush()

    expect(useUserStore.getState().user?.displayName).toBe('Avery')
    expect(useUserStore.getState().error).toBe('Cosmos unavailable')
  })

  it('a stale failure does not clobber the newest optimistic edit', async () => {
    // PUT1 fails, but PUT2 (the newest edit) was already queued behind it and
    // still goes out on top of the rolled-back state.
    mockedPut.mockResolvedValueOnce({
      data: undefined,
      error: { detail: 'Cosmos unavailable' },
      response: new Response(),
    } as never)
    mockedPut.mockResolvedValueOnce(ok('Beta') as never)

    useUserStore.getState().updateProfile({ displayName: 'Alpha' })
    useUserStore.getState().updateProfile({ displayName: 'Beta' })
    await flush()

    expect(useUserStore.getState().user?.displayName).toBe('Beta')
    expect(useUserStore.getState().confirmedUser?.displayName).toBe('Beta')
    expect(useUserStore.getState().error).toBeNull()
  })

  it('a later failure rolls back to what the server actually holds', async () => {
    mockedPut.mockResolvedValueOnce(ok('Alpha') as never)
    useUserStore.getState().updateProfile({ displayName: 'Alpha' })
    await flush()
    expect(useUserStore.getState().user?.displayName).toBe('Alpha')

    mockedPut.mockResolvedValueOnce({
      data: undefined,
      error: { detail: 'Cosmos unavailable' },
      response: new Response(),
    } as never)
    useUserStore.getState().updateProfile({ displayName: 'Beta' })
    await flush()

    // Not the optimistic 'Beta' — 'Alpha' is what the server confirmed.
    expect(useUserStore.getState().user?.displayName).toBe('Alpha')
    expect(useUserStore.getState().confirmedUser?.displayName).toBe('Alpha')
    expect(useUserStore.getState().error).toBe('Cosmos unavailable')
  })

  it('does not send an empty display name, which the backend rejects with 422', async () => {
    // UserStateUpdate declares display_name with min_length=1, so backspacing
    // the field to empty on the way to retyping it used to 422 per keystroke.
    useUserStore.getState().updateProfile({ displayName: '' })
    await flush()

    expect(mockedPut).not.toHaveBeenCalled()
    // Local state still follows the field, so typing stays responsive.
    expect(useUserStore.getState().user?.displayName).toBe('')
    expect(useUserStore.getState().error).toBeNull()

    useUserStore.getState().updateProfile({ displayName: '   ' })
    await flush()
    expect(mockedPut).not.toHaveBeenCalled()
  })

  it('resumes persisting once a real name is typed after a clear', async () => {
    mockedPut.mockResolvedValueOnce(ok('J') as never)

    useUserStore.getState().updateProfile({ displayName: '' })
    useUserStore.getState().updateProfile({ displayName: 'J' })
    await flush()

    expect(mockedPut).toHaveBeenCalledTimes(1)
    expect(mockedPut.mock.calls[0]?.[1]).toMatchObject({ body: { displayName: 'J' } })
  })

  it('a transport-level failure rolls back instead of leaving a phantom edit', async () => {
    mockedPut.mockRejectedValueOnce(new Error('network down'))

    useUserStore.getState().updateProfile({ displayName: 'Alpha' })
    await flush(40)

    expect(useUserStore.getState().user?.displayName).toBe('Avery')
    expect(useUserStore.getState().error).toBe('Could not save your profile.')
  })
})
