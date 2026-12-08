const DEFAULT_TIMEOUT_MS = 120_000

/**
 * Mouth shapes for a clip: `[offsetMs, visemeId]` pairs in playback order,
 * each held until the next. Azure viseme ids, 0 = silence.
 */
export type VisemeTrack = ReadonlyArray<readonly [number, number]>

export type AudioQueueItem = {
  url: string
  /** What the clip says, for captions. The queue only carries it. */
  caption?: string
  /** Lip-sync track for the clip, when the TTS provider emitted one. */
  visemes?: VisemeTrack
  onStart?: () => void
  onEnd?: () => void
}

/**
 * Notified as clips come and go, with the element that is actually playing.
 *
 * This exists so the judge avatar can hang a Web Audio analyser off spoken
 * bench audio for lip sync without the queue knowing anything about avatars.
 * Receives null when nothing is playing. `caption` is the clip's text and
 * `visemes` its lip-sync track, when the enqueuer supplied them, so captions
 * and the mouth can follow the same element's clock.
 */
export type ClipListener = (
  element: HTMLAudioElement | null,
  caption?: string,
  visemes?: VisemeTrack,
) => void

export class AudioPlaybackQueue {
  private queue: AudioQueueItem[] = []
  private current: HTMLAudioElement | null = null
  private currentUrl: string | null = null
  private currentCaption: string | undefined = undefined
  private currentVisemes: VisemeTrack | undefined = undefined
  private timeoutId: ReturnType<typeof setTimeout> | null = null
  private volume = 1
  private muted = false
  private listeners = new Set<ClipListener>()

  /** Subscribe to clip changes. Returns the unsubscribe function. */
  onClipChange(listener: ClipListener): () => void {
    this.listeners.add(listener)
    // Late subscribers still need to know about a clip already in flight.
    if (this.current) listener(this.current, this.currentCaption, this.currentVisemes)
    return () => {
      this.listeners.delete(listener)
    }
  }

  isPlaying(): boolean {
    return this.current !== null
  }

  private notify(element: HTMLAudioElement | null) {
    for (const listener of this.listeners) {
      try {
        if (element) listener(element, this.currentCaption, this.currentVisemes)
        else listener(null)
      } catch (error) {
        // A broken listener must not stall the queue: the clip still has to
        // finish and release its blob URL.
        console.warn('[audio] clip listener failed', error)
      }
    }
  }

  setVolume(volume: number) {
    this.volume = volume
    if (this.current) this.current.volume = volume
  }

  setMuted(muted: boolean) {
    if (muted === this.muted) return
    this.muted = muted
    // Muting drops everything pending. Keeping the backlog would replay stale
    // bench audio the moment sound came back on.
    if (muted) this.stop()
  }

  enqueue(item: AudioQueueItem) {
    if (this.muted) {
      URL.revokeObjectURL(item.url)
      return
    }
    this.queue.push(item)
    if (!this.current) {
      void this.playNext()
    }
  }

  /** Drop the clip in flight and everything queued behind it. */
  stop() {
    this.clearCurrent()
    for (const item of this.queue) URL.revokeObjectURL(item.url)
    this.queue = []
  }

  private clearCurrent() {
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId)
      this.timeoutId = null
    }
    if (this.current) {
      this.current.onended = null
      this.current.pause()
      this.current = null
    }
    // Every path out of a clip revokes its blob URL, including the ones that
    // never reach onended.
    if (this.currentUrl !== null) {
      URL.revokeObjectURL(this.currentUrl)
      this.currentUrl = null
    }
    this.currentCaption = undefined
    this.currentVisemes = undefined
    this.notify(null)
  }

  private async playNext() {
    const next = this.queue.shift()
    if (!next) return

    const player = new Audio(next.url)
    player.volume = this.volume
    this.current = player
    this.currentUrl = next.url
    this.currentCaption = next.caption
    this.currentVisemes = next.visemes
    this.notify(player)
    next.onStart?.()

    this.timeoutId = setTimeout(() => {
      console.warn('[audio] playback timed out; skipping clip')
      this.finishCurrent(player, next.onEnd)
    }, DEFAULT_TIMEOUT_MS)

    player.onended = () => {
      this.finishCurrent(player, next.onEnd)
    }

    try {
      await player.play()
    } catch (error) {
      console.warn('[audio] playback blocked or failed', error)
      this.finishCurrent(player, next.onEnd)
    }
  }

  /** Advance past *player*, ignoring the call if that clip is already gone.
   *  A timeout and an onended can both fire for the same clip. */
  private finishCurrent(player: HTMLAudioElement, onEnd?: () => void) {
    if (this.current !== player) return
    this.clearCurrent()
    onEnd?.()
    void this.playNext()
  }
}

let sharedQueue: AudioPlaybackQueue | null = null

export function getAudioPlaybackQueue(): AudioPlaybackQueue {
  if (!sharedQueue) sharedQueue = new AudioPlaybackQueue()
  return sharedQueue
}

export function audioMimeType(format: string): string {
  // Substring matching, not equality: the backend sends bare codec names
  // ("mpeg", "opus") but also full types ("audio/wav") depending on provider.
  const normalized = format.toLowerCase()
  if (normalized.includes('wav')) return 'audio/wav'
  if (normalized.includes('ogg') || normalized.includes('opus')) return 'audio/ogg'
  return 'audio/mpeg'
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

export function enqueueSpokenAudio(
  audioBase64: string,
  format: string,
  callbacks?: {
    caption?: string
    visemes?: VisemeTrack
    onStart?: () => void
    onEnd?: () => void
  },
) {
  const bytes = base64ToBytes(audioBase64)
  const audioBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer
  const blob = new Blob([audioBuffer], { type: audioMimeType(format) })
  const url = URL.createObjectURL(blob)
  getAudioPlaybackQueue().enqueue({ url, ...callbacks })
}
