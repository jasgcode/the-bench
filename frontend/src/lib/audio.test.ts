import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { AudioPlaybackQueue, audioMimeType } from './audio'

describe('AudioPlaybackQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('plays clips sequentially', async () => {
    const play = vi.fn().mockImplementation(function play(this: HTMLAudioElement) {
      queueMicrotask(() => this.onended?.(new Event('ended')))
      return Promise.resolve()
    })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        play = play
        pause = vi.fn()
      },
    )

    const queue = new AudioPlaybackQueue()
    queue.enqueue({ url: 'blob:first' })
    queue.enqueue({ url: 'blob:second' })

    await vi.runAllTimersAsync()

    expect(play).toHaveBeenCalledTimes(2)
  })

  it('revokes the blob URL of every clip it drops', async () => {
    const revoke = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: revoke })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        // Never resolves to "ended": the clip is still in flight when we stop.
        play = vi.fn().mockResolvedValue(undefined)
        pause = vi.fn()
      },
    )

    const queue = new AudioPlaybackQueue()
    queue.enqueue({ url: 'blob:playing' })
    queue.enqueue({ url: 'blob:queued' })
    await vi.runAllTimersAsync()

    queue.stop()

    expect(revoke).toHaveBeenCalledWith('blob:playing')
    expect(revoke).toHaveBeenCalledWith('blob:queued')
  })

  it('drops the backlog when muted so stale audio cannot replay', async () => {
    const revoke = vi.fn()
    const play = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: revoke })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        play = play
        pause = vi.fn()
      },
    )

    const queue = new AudioPlaybackQueue()
    queue.enqueue({ url: 'blob:one' })
    queue.enqueue({ url: 'blob:two' })
    await vi.runAllTimersAsync()
    play.mockClear()

    queue.setMuted(true)
    queue.setMuted(false)
    queue.enqueue({ url: 'blob:fresh' })
    await vi.runAllTimersAsync()

    expect(play).toHaveBeenCalledTimes(1)
  })

  it('maps codec names and full media types to a playable mime type', () => {
    expect(audioMimeType('mpeg')).toBe('audio/mpeg')
    expect(audioMimeType('audio/wav')).toBe('audio/wav')
    expect(audioMimeType('ogg')).toBe('audio/ogg')
    expect(audioMimeType('opus')).toBe('audio/ogg')
    expect(audioMimeType('something-else')).toBe('audio/mpeg')
  })

  it('hands the playing element to clip listeners, then clears it', async () => {
    // A holder, not a bare `let`: assigning from inside the mock narrows a
    // plain local to never as far as the checker is concerned.
    const clip: { end: (() => void) | null } = { end: null }
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        play = vi.fn().mockImplementation(function play(this: HTMLAudioElement) {
          clip.end = () => this.onended?.(new Event('ended'))
          return Promise.resolve()
        })
        pause = vi.fn()
      },
    )

    const queue = new AudioPlaybackQueue()
    const seen: (HTMLAudioElement | null)[] = []
    queue.onClipChange((element) => seen.push(element))

    queue.enqueue({ url: 'blob:one' })
    // Step, do not drain: draining would fire the 120s stuck-clip timeout and
    // end the clip we are trying to observe mid-playback.
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.at(-1)).not.toBeNull()

    clip.end?.()
    await vi.advanceTimersByTimeAsync(1)
    // Lip sync has to know the bench stopped talking, not just that it started.
    expect(seen.at(-1)).toBeNull()
  })

  it('hands clip listeners the caption of the clip that is playing', async () => {
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        play = vi.fn().mockResolvedValue(undefined)
        pause = vi.fn()
      },
    )

    const queue = new AudioPlaybackQueue()
    queue.enqueue({ url: 'blob:one', caption: 'Counsel, what is your rule?' })
    await vi.advanceTimersByTimeAsync(1)

    // Subscribing mid-clip, the way the stage mounts after audio has started.
    const seen: (string | undefined)[] = []
    queue.onClipChange((_element, caption) => seen.push(caption))
    expect(seen).toEqual(['Counsel, what is your rule?'])

    queue.stop()
    expect(seen.at(-1)).toBeUndefined()
  })

  it('hands clip listeners the viseme track of the clip that is playing', async () => {
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        play = vi.fn().mockResolvedValue(undefined)
        pause = vi.fn()
      },
    )
    const track = [
      [0, 0],
      [90, 21],
    ] as const

    const queue = new AudioPlaybackQueue()
    queue.enqueue({ url: 'blob:one', visemes: track })
    await vi.advanceTimersByTimeAsync(1)

    // A late subscriber (the avatar canvas mounts lazily) still gets the track.
    const seen: unknown[] = []
    queue.onClipChange((_element, _caption, visemes) => seen.push(visemes))
    expect(seen).toEqual([track])

    queue.stop()
    expect(seen.at(-1)).toBeUndefined()
  })

  it('keeps playing when a listener throws', async () => {
    const play = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('URL', { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() })
    vi.stubGlobal(
      'Audio',
      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, ev: Event) => void) | null = null
        play = play
        pause = vi.fn()
      },
    )
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const queue = new AudioPlaybackQueue()
    queue.onClipChange(() => {
      throw new Error('analyser exploded')
    })
    queue.enqueue({ url: 'blob:one' })
    await vi.advanceTimersByTimeAsync(1)

    expect(play).toHaveBeenCalledTimes(1)
  })
})
