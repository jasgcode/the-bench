import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHearingAutosave } from './hearingAutosave'

describe('hearing autosave', () => {
  afterEach(() => vi.useRealTimers())

  it('debounces bursty live updates into one persistence checkpoint', async () => {
    vi.useFakeTimers()
    const persist = vi.fn(async () => undefined)
    const autosave = createHearingAutosave(persist, 5_000)

    autosave.schedule()
    autosave.schedule()
    await vi.advanceTimersByTimeAsync(4_999)
    expect(persist).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(persist).toHaveBeenCalledTimes(1)
  })
})
