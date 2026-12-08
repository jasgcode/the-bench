import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAudioPlaybackQueue } from '../../../lib/audio'
import { useBenchCaption, type JudgeLine } from './useBenchCaption'

class FakeAudio extends EventTarget {
  static last: FakeAudio | null = null
  volume = 1
  currentTime = 0
  duration = 4
  onended: (() => void) | null = null
  constructor() {
    super()
    FakeAudio.last = this
  }
  play = vi.fn().mockResolvedValue(undefined)
  pause = vi.fn()
}

const QUESTION = 'Counsel, what is your limiting principle? And which case supports it.'

describe('useBenchCaption', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() })
  })

  afterEach(() => {
    act(() => getAudioPlaybackQueue().stop())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows nothing while captions are off', () => {
    const { result } = renderHook(() => useBenchCaption(false, null))
    act(() => getAudioPlaybackQueue().enqueue({ url: 'blob:q', caption: QUESTION }))
    expect(result.current).toBe('')
  })

  it('advances cues with the playing clip and clears when it ends', () => {
    const { result } = renderHook(() => useBenchCaption(true, null))
    act(() => getAudioPlaybackQueue().enqueue({ url: 'blob:q', caption: QUESTION }))
    expect(result.current).toBe('Counsel, what is your limiting principle?')

    const clip = FakeAudio.last!
    act(() => {
      clip.currentTime = 3.5
      clip.dispatchEvent(new Event('timeupdate'))
    })
    expect(result.current).toBe('And which case supports it.')

    act(() => getAudioPlaybackQueue().stop())
    expect(result.current).toBe('')
  })

  it('captions an unvoiced judge turn for a reading window', () => {
    let line: JudgeLine | null = { id: 'old', text: 'Earlier question from history.' }
    const { result, rerender } = renderHook(() => useBenchCaption(true, line))
    // The turn that was already there at mount is history, not live speech.
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current).toBe('')

    line = { id: 'new', text: QUESTION }
    rerender()
    act(() => vi.advanceTimersByTime(500))
    expect(result.current).toBe('Counsel, what is your limiting principle?')

    act(() => vi.advanceTimersByTime(20_000))
    expect(result.current).toBe('')
  })

  it('does not repeat a voiced line once its clip has finished', () => {
    let line: JudgeLine | null = null
    const { result, rerender } = renderHook(() => useBenchCaption(true, line))
    act(() => getAudioPlaybackQueue().enqueue({ url: 'blob:q', caption: QUESTION }))
    line = { id: 'q', text: QUESTION }
    rerender()
    act(() => getAudioPlaybackQueue().stop())
    act(() => vi.advanceTimersByTime(500))
    expect(result.current).toBe('')
  })
})
