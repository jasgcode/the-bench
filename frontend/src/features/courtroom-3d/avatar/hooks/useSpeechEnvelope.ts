import { useEffect, useRef } from 'react'
import { getAudioPlaybackQueue, type VisemeTrack } from '../../../../lib/audio'
import { LoudnessEnvelope, loudnessFromTimeDomain } from '../speech'

/**
 * Tracks how loudly the bench is currently speaking, for lip sync, and which
 * clip it is: the element (whose `currentTime` is the clock a viseme track is
 * read against) and that clip's track, when the backend sent one.
 *
 * Returns a ref rather than state on purpose: this updates every animation
 * frame, and re-rendering React 60 times a second to move a jaw would cost
 * more than the rest of the scene combined. The render loop reads `.current`.
 */
export function useSpeechEnvelope(enabled: boolean) {
  const loudness = useRef(0)
  const envelope = useRef(new LoudnessEnvelope())
  const analyser = useRef<AnalyserNode | null>(null)
  const buffer = useRef<Float32Array<ArrayBuffer>>(new Float32Array(new ArrayBuffer(0)))
  const clip = useRef<{ element: HTMLAudioElement; visemes: VisemeTrack | null } | null>(null)

  useEffect(() => {
    if (!enabled) return undefined

    const AudioContextCtor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextCtor) return undefined

    const context = new AudioContextCtor()
    const node = context.createAnalyser()
    // 1024 is roughly 21ms at 48kHz: short enough to catch syllable onsets,
    // long enough that the RMS is not dominated by a single waveform cycle.
    node.fftSize = 1024
    node.connect(context.destination)
    analyser.current = node
    buffer.current = new Float32Array(
      new ArrayBuffer(node.fftSize * Float32Array.BYTES_PER_ELEMENT),
    )

    // An element can only ever be wired into one MediaElementSource, and the
    // node keeps the element audible, so sources are created once per clip and
    // never torn down before the clip ends.
    const sources = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>()

    const unsubscribe = getAudioPlaybackQueue().onClipChange((element, _caption, visemes) => {
      if (!element) {
        clip.current = null
        envelope.current.reset()
        loudness.current = 0
        return
      }
      clip.current = { element, visemes: visemes ?? null }
      if (sources.has(element)) return
      try {
        const source = context.createMediaElementSource(element)
        source.connect(node)
        sources.set(element, source)
        // Browsers suspend contexts created outside a gesture; playback itself
        // is the gesture-adjacent moment where resuming tends to be allowed.
        void context.resume().catch(() => undefined)
      } catch (error) {
        console.warn('[avatar] could not analyse spoken audio', error)
      }
    })

    return () => {
      unsubscribe()
      clip.current = null
      analyser.current = null
      void context.close().catch(() => undefined)
    }
  }, [enabled])

  /** Call once per frame from the render loop. */
  function sample(deltaSeconds: number): number {
    const node = analyser.current
    if (!node) {
      loudness.current = envelope.current.push(0, deltaSeconds)
      return loudness.current
    }
    node.getFloatTimeDomainData(buffer.current)
    const rms = loudnessFromTimeDomain(buffer.current)
    loudness.current = envelope.current.push(rms, deltaSeconds)
    return loudness.current
  }

  /**
   * The playing clip's viseme track and its playback position in ms, or nulls
   * when nothing with a track is playing. Read per frame alongside `sample`.
   */
  function playback(): { track: VisemeTrack | null; ms: number | null } {
    const playing = clip.current
    if (!playing?.visemes) return { track: null, ms: null }
    return { track: playing.visemes, ms: playing.element.currentTime * 1000 }
  }

  return { loudness, sample, playback }
}
