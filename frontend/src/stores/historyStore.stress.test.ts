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
import { useHistoryStore, type HistoryEntry } from './historyStore'

const mockedApi = vi.mocked(apiClient)

function writeOk(): never {
  return { data: undefined, error: undefined, response: new Response() } as never
}

function draft(id: string, overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id,
    title: 'Untitled research',
    bucket: 'today',
    pinned: false,
    started: false,
    ...overrides,
  }
}

/** Drain the microtask queue until `cond` holds (or ticks run out). */
async function until(cond: () => boolean, ticks = 5_000): Promise<void> {
  for (let index = 0; index < ticks; index += 1) {
    if (cond()) return
    await Promise.resolve()
  }
  expect(cond()).toBe(true)
}

describe('historyStore under stress', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useHistoryStore.getState().clear()
    mockedApi.GET.mockResolvedValue({ data: [], error: undefined, response: new Response() })
    mockedApi.POST.mockResolvedValue(writeOk())
    mockedApi.PATCH.mockResolvedValue(writeOk())
    mockedApi.DELETE.mockResolvedValue(writeOk())
  })

  it('persists 50 rapid mutations on one session in mutation order', async () => {
    const store = useHistoryStore.getState()
    store.prepend('research', draft('s1'))

    // The create must land before any patch is sent; it resolves immediately.
    await until(() => mockedApi.POST.mock.calls.length === 1)

    const expectedBodies: Record<string, unknown>[] = []
    for (let index = 0; index < 50; index += 1) {
      switch (index % 3) {
        case 0:
          store.rename('research', 's1', `Title ${index}`)
          expectedBodies.push({ title: `Title ${index}` })
          break
        case 1:
          store.togglePin('research', 's1')
          expectedBodies.push({ pinned: index % 6 === 1 })
          break
        default:
          store.markStarted('research', 's1', `query ${index}`)
          expectedBodies.push({ started: true, query: `query ${index}`, title: `query ${index}` })
      }
    }

    await until(() => mockedApi.PATCH.mock.calls.length === expectedBodies.length)

    const patchBodies = mockedApi.PATCH.mock.calls.map(
      (call) => (call[1] as { body: Record<string, unknown> }).body,
    )
    expect(patchBodies).toEqual(expectedBodies)
    // The optimistic state matches the last mutations: rename(48) then pin(49),
    // with markStarted(47) still providing started/query.
    expect(useHistoryStore.getState().byMode.research[0]).toMatchObject({
      title: 'Title 48',
      pinned: true,
      started: true,
      query: 'query 47',
    })
  })

  it('lets one stalled session not block writes for other sessions', async () => {
    let releaseCreate: (value: {
      data: undefined
      error: undefined
      response: Response
    }) => void = () => {}
    const gated = new Promise<{ data: undefined; error: undefined; response: Response }>(
      (resolve) => {
        releaseCreate = resolve
      },
    )
    mockedApi.POST.mockImplementation((path) =>
      path === '/api/sessions' && mockedApi.POST.mock.calls.length === 1 ? gated : writeOk(),
    ) as never

    const store = useHistoryStore.getState()
    store.prepend('research', draft('stalled'))
    store.prepend('research', draft('healthy'))

    // The healthy session's create resolves even though 'stalled' is gated.
    await until(() => mockedApi.POST.mock.calls.length === 2)
    store.rename('research', 'healthy', 'Healthy title')
    await until(() => mockedApi.PATCH.mock.calls.length === 1)
    expect(
      (mockedApi.PATCH.mock.calls[0]?.[1] as { params: { path: { session_id: string } } }).params
        .path.session_id,
    ).toBe('healthy')

    releaseCreate({ data: undefined, error: undefined, response: new Response() })
    await until(() => mockedApi.POST.mock.calls.length === 2)
  })

  it('clear() cancels queued and in-flight writes for every session', async () => {
    let releaseCreate: (value: {
      data: undefined
      error: undefined
      response: Response
    }) => void = () => {}
    const gated = new Promise<{ data: undefined; error: undefined; response: Response }>(
      (resolve) => {
        releaseCreate = resolve
      },
    )
    mockedApi.POST.mockReturnValue(gated as never)

    const store = useHistoryStore.getState()
    store.prepend('research', draft('s1'))
    store.rename('research', 's1', 'Queued rename')
    store.prepend('research', draft('s2'))
    store.remove('research', 's2')
    store.clear()

    releaseCreate({ data: undefined, error: undefined, response: new Response() })
    await until(() => true)

    // The generation guard cancels everything: nothing hits the API at all.
    expect(mockedApi.POST).not.toHaveBeenCalled()
    expect(mockedApi.PATCH).not.toHaveBeenCalled()
    expect(mockedApi.DELETE).not.toHaveBeenCalled()
    expect(useHistoryStore.getState().byMode.research).toEqual([])
  })

  it('create followed by immediate remove persists POST then DELETE only', async () => {
    const store = useHistoryStore.getState()
    store.prepend('research', draft('s1'))
    store.remove('research', 's1')

    await until(() => mockedApi.DELETE.mock.calls.length === 1)

    expect(mockedApi.POST).toHaveBeenCalledTimes(1)
    expect(mockedApi.PATCH).not.toHaveBeenCalled()
    // The delete must be serialized after the create, never before.
    expect(mockedApi.POST.mock.invocationCallOrder[0]).toBeLessThan(
      mockedApi.DELETE.mock.invocationCallOrder[0]!,
    )
  })
})
