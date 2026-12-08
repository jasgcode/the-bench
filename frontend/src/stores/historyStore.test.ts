import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/client', () => ({
  apiClient: {
    GET: vi.fn(),
    POST: vi.fn(),
    PATCH: vi.fn(),
    DELETE: vi.fn(),
  },
}))

import { apiClient } from '../api/client'
import { sessionWritesSettled, useHistoryStore } from './historyStore'

const mockedApi = vi.mocked(apiClient)

async function flushPromises(times = 3) {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve()
  }
}

// openapi-fetch returns a discriminated union; the store only inspects `error`
// on writes, so cast an empty success stub to the per-route result type.
function writeOk(): never {
  return { data: undefined, error: undefined, response: new Response() } as never
}

describe('historyStore persistence adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useHistoryStore.getState().clear()
    mockedApi.GET.mockResolvedValue({ data: [], error: undefined, response: new Response() })
    mockedApi.POST.mockResolvedValue(writeOk())
    mockedApi.PATCH.mockResolvedValue(writeOk())
    mockedApi.DELETE.mockResolvedValue(writeOk())
  })

  it('serializes start patches after the create request for the same session', async () => {
    let resolveCreate: (value: { data: undefined; error: undefined; response: Response }) => void
    const createPending = new Promise<{ data: undefined; error: undefined; response: Response }>(
      (resolve) => {
        resolveCreate = resolve
      },
    )
    mockedApi.POST.mockReturnValue(createPending as never)

    useHistoryStore.getState().prepend('research', {
      id: 's1',
      title: 'Untitled research',
      bucket: 'today',
      pinned: false,
      started: false,
    })
    useHistoryStore.getState().markStarted('research', 's1', 'qualified immunity')

    await flushPromises()
    expect(mockedApi.POST).toHaveBeenCalledTimes(1)
    expect(mockedApi.PATCH).not.toHaveBeenCalled()

    resolveCreate!({ data: undefined, error: undefined, response: new Response() })
    // The patch is chained off the create's full promise chain (handlers
    // included), so it needs several microtask ticks to settle after the
    // create resolves, flush generously to avoid a tick-count race.
    await flushPromises(12)

    expect(mockedApi.PATCH).toHaveBeenCalledWith('/api/sessions/{session_id}', {
      params: { path: { session_id: 's1' } },
      body: { started: true, query: 'qualified immunity', title: 'qualified immunity' },
    })
  })

  it('creates an entry that is already started, and reports when its writes have landed', async () => {
    const id = useHistoryStore.getState().createStarted('hearing', 'State v. Okafor (attempt 2)')

    expect(useHistoryStore.getState().byMode.hearing[0]).toMatchObject({
      id,
      title: 'State v. Okafor (attempt 2)',
      started: true,
    })
    // Nothing has been sent yet; a content save must wait for this.
    expect(mockedApi.POST).not.toHaveBeenCalled()

    await sessionWritesSettled(id)

    expect(mockedApi.POST).toHaveBeenCalledWith('/api/sessions', {
      body: { id, mode: 'hearing', title: 'State v. Okafor (attempt 2)', query: null },
    })
    expect(mockedApi.PATCH).toHaveBeenCalledWith('/api/sessions/{session_id}', {
      params: { path: { session_id: id } },
      body: { started: true },
    })
    expect(mockedApi.POST.mock.invocationCallOrder[0]!).toBeLessThan(
      mockedApi.PATCH.mock.invocationCallOrder[0]!,
    )
  })

  it('preserves local optimistic entries when hydration returns older server data', async () => {
    mockedApi.GET.mockResolvedValue({
      data: [
        {
          id: 'server-session',
          mode: 'hearing',
          title: 'Server hearing',
          createdAt: new Date().toISOString(),
          pinned: false,
          started: true,
          query: null,
        },
      ],
      error: undefined,
      response: new Response(),
    })

    useHistoryStore.getState().prepend('hearing', {
      id: 'local-session',
      title: 'Untitled hearing',
      bucket: 'today',
      pinned: false,
      started: false,
    })

    await useHistoryStore.getState().hydrate()

    expect(useHistoryStore.getState().byMode.hearing.map((entry) => entry.id)).toEqual([
      'local-session',
      'server-session',
    ])
  })

  it('creates unique hearing drafts and persists each placeholder', async () => {
    const first = useHistoryStore.getState().createDraft('hearing')
    const second = useHistoryStore.getState().createDraft('hearing')

    expect(first).not.toBe(second)
    expect(useHistoryStore.getState().byMode.hearing).toEqual([
      expect.objectContaining({ id: second, title: 'Untitled hearing', started: false }),
      expect.objectContaining({ id: first, title: 'Untitled hearing', started: false }),
    ])

    await flushPromises(12)
    expect(mockedApi.POST).toHaveBeenCalledTimes(2)
  })

  it('creates and persists Socratic drafts in their own history', async () => {
    const id = useHistoryStore.getState().createDraft('socratic' as never)
    const socraticEntries = (
      useHistoryStore.getState().byMode as Record<string, { id: string; title: string }[]>
    ).socratic

    expect(socraticEntries).toEqual([
      expect.objectContaining({ id, title: 'Untitled Socratic session', started: false }),
    ])

    await flushPromises(12)
    expect(mockedApi.POST).toHaveBeenCalledWith('/api/sessions', {
      body: {
        id,
        mode: 'socratic',
        title: 'Untitled Socratic session',
        query: null,
      },
    })
  })

  it('ensures a route-addressed draft once without overwriting it', async () => {
    useHistoryStore.setState({ hydrationStatus: 'ready' })
    const first = useHistoryStore.getState().ensureDraft('hearing', 'route-hearing')
    const second = useHistoryStore.getState().ensureDraft('hearing', 'route-hearing')

    expect(first).toBe('route-hearing')
    expect(second).toBe('route-hearing')
    expect(useHistoryStore.getState().byMode.hearing).toHaveLength(1)

    await flushPromises(12)
    expect(mockedApi.POST).toHaveBeenCalledTimes(1)
  })

  it('does not auto-create a deep-link draft until successful hydration completes', async () => {
    let resolveHydration: (value: { data: never[]; error: undefined; response: Response }) => void
    mockedApi.GET.mockReturnValue(
      new Promise((resolve) => {
        resolveHydration = resolve
      }) as never,
    )

    const hydration = useHistoryStore.getState().hydrate()
    expect(useHistoryStore.getState().hydrationStatus).toBe('loading')
    useHistoryStore.getState().ensureDraft('hearing', 'saved-hearing')
    await flushPromises()
    expect(mockedApi.POST).not.toHaveBeenCalled()

    resolveHydration!({ data: [], error: undefined, response: new Response() })
    await hydration
    useHistoryStore.getState().ensureDraft('hearing', 'saved-hearing')
    await flushPromises(12)

    expect(useHistoryStore.getState().hydrationStatus).toBe('ready')
    expect(mockedApi.POST).toHaveBeenCalledTimes(1)
  })
})
