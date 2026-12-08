import type { VisemeTrack } from '../../../lib/audio'
import { blendshapeEntries, clampWeight, type BlendshapeWeights } from './arkit'

/**
 * Two ways to move a mouth, in ascending order of fidelity.
 *
 * 1. `mouthFromLoudness` drives the jaw from the playing clip's envelope.
 *    Works with nothing but an audio element: the fallback for voices that
 *    emit no visemes (OpenAI, Groq) or a frame that arrived without a track.
 * 2. `mouthFromViseme` drives shaped phonemes from a viseme track. The backend
 *    forwards Azure's synthesis-time viseme events on the spoken frame, and
 *    `mouthForFrame` indexes that track by the clip's playback time, with
 *    loudness as an amplitude multiplier.
 */

/** Azure Speech viseme ids (0–21). Id 0 is silence. */
export type VisemeId = number

/**
 * Viseme id to blendshapes. Several ids share a mouth pose, because visemes
 * are visual rather than phonetic, so /p/ /b/ /m/ are one shape.
 */
const VISEME_POSES: Record<number, BlendshapeWeights> = {
  0: {},
  1: { jawOpen: 0.28, mouthStretchLeft: 0.16, mouthStretchRight: 0.16 }, // æ ə ʌ
  2: { jawOpen: 0.52, mouthStretchLeft: 0.1, mouthStretchRight: 0.1 }, // ɑ
  3: { jawOpen: 0.38, mouthFunnel: 0.34, mouthPucker: 0.2 }, // ɔ
  4: { jawOpen: 0.24, mouthStretchLeft: 0.3, mouthStretchRight: 0.3 }, // ɛ ʊ
  5: { jawOpen: 0.18, mouthFunnel: 0.22 }, // ɝ
  6: { jawOpen: 0.14, mouthStretchLeft: 0.34, mouthStretchRight: 0.34 }, // j i ɪ
  7: { mouthPucker: 0.6, mouthFunnel: 0.36 }, // w u
  8: { jawOpen: 0.34, mouthFunnel: 0.42, mouthPucker: 0.24 }, // o
  9: { jawOpen: 0.44, mouthFunnel: 0.2 }, // aʊ
  10: { jawOpen: 0.36, mouthFunnel: 0.3, mouthPucker: 0.18 }, // ɔɪ
  11: { jawOpen: 0.42, mouthStretchLeft: 0.2, mouthStretchRight: 0.2 }, // aɪ
  12: { jawOpen: 0.16 }, // h
  13: { mouthFunnel: 0.3, mouthPucker: 0.28 }, // ɹ
  14: { jawOpen: 0.14, tongueOut: 0.08 }, // l
  15: { jawOpen: 0.1, mouthStretchLeft: 0.18, mouthStretchRight: 0.18 }, // s z
  16: { mouthPucker: 0.4, mouthFunnel: 0.28 }, // ʃ tʃ dʒ ʒ
  17: { jawOpen: 0.12, tongueOut: 0.1 }, // ð
  18: { mouthRollLower: 0.42, mouthUpperUpLeft: 0.16, mouthUpperUpRight: 0.16 }, // f v
  19: { jawOpen: 0.12, tongueOut: 0.06 }, // d t n θ
  20: { jawOpen: 0.2 }, // k g ŋ
  21: { mouthClose: 0.6, mouthPressLeft: 0.3, mouthPressRight: 0.3 }, // p b m
}

export function mouthFromViseme(viseme: VisemeId, intensity = 1): BlendshapeWeights {
  const pose = VISEME_POSES[viseme]
  if (!pose) return {}
  const scale = clampWeight(intensity)
  const out: BlendshapeWeights = {}
  for (const [name, weight] of blendshapeEntries(pose)) {
    out[name] = clampWeight(weight * scale)
  }
  return out
}

/**
 * Envelope-driven mouth shape.
 *
 * Loudness alone cannot tell an "oo" from an "ee", so this opens the jaw and
 * adds a little funnel rather than pretending to know the phoneme. Read at
 * conversational distance it is convincing; read as a close-up it is not,
 * which is the argument for wiring the viseme track when it exists.
 */
export function mouthFromLoudness(loudness: number): BlendshapeWeights {
  const level = clampWeight(loudness)
  if (level < 0.02) return {}
  return {
    jawOpen: clampWeight(level * 0.55),
    mouthFunnel: clampWeight(level * 0.2),
    mouthLowerDownLeft: clampWeight(level * 0.18),
    mouthLowerDownRight: clampWeight(level * 0.18),
  }
}

/**
 * Smooths a raw RMS reading into something a face can follow.
 *
 * Speech envelopes are spiky. A fast attack keeps consonant onsets crisp while
 * a slower release stops the jaw snapping shut between syllables, which is the
 * single most common reason cheap lip sync reads as chattering.
 */
export class LoudnessEnvelope {
  private value = 0
  private readonly attackLambda: number
  private readonly releaseLambda: number

  constructor(attackLambda = 28, releaseLambda = 9) {
    this.attackLambda = attackLambda
    this.releaseLambda = releaseLambda
  }

  push(rms: number, deltaSeconds: number): number {
    const target = clampWeight(rms)
    const lambda = target > this.value ? this.attackLambda : this.releaseLambda
    const alpha = 1 - Math.exp(-lambda * Math.max(0, deltaSeconds))
    this.value += (target - this.value) * alpha
    if (this.value < 0.001) this.value = 0
    return this.value
  }

  reset() {
    this.value = 0
  }

  get current(): number {
    return this.value
  }
}

/**
 * RMS of a time-domain buffer, normalized into a usable 0..1 range.
 *
 * Speech RMS rarely exceeds ~0.3, so raw values would barely part the lips.
 * The gain maps a normal speaking level onto most of the jaw's travel.
 */
export function loudnessFromTimeDomain(samples: Float32Array, gain = 3.2): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i] ?? 0
    sum += sample * sample
  }
  return clampWeight(Math.sqrt(sum / samples.length) * gain)
}

/** Hard cap on accepted track length; the backend sends at most 1,500. */
const MAX_TRACK_ENTRIES = 2_000

/**
 * Validate a wire `visemes` field. Returns null for anything that is not a
 * non-empty list of `[offsetMs, id]` pairs, so the caller falls back to
 * loudness rather than animating garbage.
 */
export function parseVisemeTrack(raw: unknown): VisemeTrack | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const track: (readonly [number, number])[] = []
  let lastOffset = -Infinity
  for (const entry of raw.slice(0, MAX_TRACK_ENTRIES)) {
    if (!Array.isArray(entry) || entry.length < 2) return null
    const [offset, id] = entry as unknown[]
    if (typeof offset !== 'number' || typeof id !== 'number') return null
    if (!Number.isFinite(offset) || offset < lastOffset || !(id in VISEME_POSES)) return null
    track.push([offset, id])
    lastOffset = offset
  }
  return track
}

/**
 * The viseme in effect at `timeMs` into the clip: the last entry at or before
 * it, held until the next. Null before the first entry or for an empty track.
 * Binary search, since this runs every frame.
 */
export function visemeAt(track: VisemeTrack, timeMs: number): VisemeId | null {
  let lo = 0
  let hi = track.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const entry = track[mid]
    if (entry && entry[0] <= timeMs) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found >= 0 ? (track[found]?.[1] ?? null) : null
}

/**
 * How far ahead of the audio clock to read the track. The rig damps toward
 * its target (time constant ~70ms), so reading slightly early lands each
 * shape on its sound instead of after it. Lips also lead sound in real
 * speech, which is why a late mouth reads as dubbed.
 */
export const VISEME_LEAD_MS = 60

/**
 * Viseme pose scale for a loudness reading. Loudness modulates the shape
 * rather than gating it: the floor keeps a quiet consonant visible, and the
 * analyser can lag the clip by a buffer, which would otherwise swallow onsets.
 */
export function visemeIntensity(loudness: number): number {
  return clampWeight(0.55 + 0.6 * clampWeight(loudness))
}

/**
 * The mouth for one rendered frame of speech.
 *
 * With a track, the shape comes from the viseme at the clip's playback time
 * and loudness scales it. Without one (no track, or the clock is not running
 * yet), loudness alone drives the jaw, which is the pre-viseme behaviour.
 */
export function mouthForFrame(
  track: VisemeTrack | null | undefined,
  playbackMs: number | null,
  loudness: number,
): BlendshapeWeights {
  if (!track || track.length === 0 || playbackMs === null) return mouthFromLoudness(loudness)
  const viseme = visemeAt(track, playbackMs + VISEME_LEAD_MS)
  if (viseme === null) return mouthFromLoudness(loudness)
  return mouthFromViseme(viseme, visemeIntensity(loudness))
}
