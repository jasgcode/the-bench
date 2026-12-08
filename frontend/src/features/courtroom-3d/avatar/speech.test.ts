import { describe, expect, it } from 'vitest'
import {
  LoudnessEnvelope,
  loudnessFromTimeDomain,
  mouthForFrame,
  mouthFromLoudness,
  mouthFromViseme,
  parseVisemeTrack,
  VISEME_LEAD_MS,
  visemeAt,
} from './speech'

describe('speech to mouth', () => {
  it('keeps the mouth shut in silence', () => {
    expect(mouthFromLoudness(0)).toEqual({})
    expect(mouthFromLoudness(0.01)).toEqual({})
  })

  it('opens the jaw with loudness', () => {
    const quiet = mouthFromLoudness(0.2).jawOpen ?? 0
    const loud = mouthFromLoudness(0.9).jawOpen ?? 0
    expect(loud).toBeGreaterThan(quiet)
    expect(loud).toBeLessThanOrEqual(1)
  })

  it('closes the lips on the p/b/m viseme rather than opening them', () => {
    const closed = mouthFromViseme(21)
    expect(closed.mouthClose).toBeGreaterThan(0)
    expect(closed.jawOpen ?? 0).toBe(0)
  })

  it('treats an unknown viseme id as silence', () => {
    expect(mouthFromViseme(99)).toEqual({})
  })

  it('rises faster than it falls, so syllables do not chatter', () => {
    const attack = new LoudnessEnvelope()
    const release = new LoudnessEnvelope()

    attack.push(1, 1 / 60)
    release.push(1, 10) // saturate
    const beforeRelease = release.current
    release.push(0, 1 / 60)

    expect(attack.current).toBeGreaterThan(beforeRelease - release.current)
  })

  it('reads silence as zero loudness', () => {
    expect(loudnessFromTimeDomain(new Float32Array(256))).toBe(0)
  })

  it('scales a normal speaking level into usable range', () => {
    const samples = new Float32Array(256).fill(0.25)
    expect(loudnessFromTimeDomain(samples)).toBeGreaterThan(0.5)
  })
})

// "Counsel": silence, k, ɑ-ish, n, s, l, silence. Offsets in ms.
const TRACK = [
  [0, 0],
  [100, 20],
  [180, 2],
  [300, 19],
  [380, 15],
  [460, 14],
  [560, 0],
] as const

describe('viseme track sync', () => {
  it('holds each viseme until the next one', () => {
    expect(visemeAt(TRACK, 0)).toBe(0)
    expect(visemeAt(TRACK, 99)).toBe(0)
    expect(visemeAt(TRACK, 100)).toBe(20)
    expect(visemeAt(TRACK, 250)).toBe(2)
    expect(visemeAt(TRACK, 10_000)).toBe(0)
  })

  it('has no viseme before the track starts or on an empty track', () => {
    expect(visemeAt([[50, 2]], 10)).toBeNull()
    expect(visemeAt([], 10)).toBeNull()
  })

  it('shapes the mouth from the viseme at playback time, read slightly ahead', () => {
    // Just before the ɑ at 180ms, the lead already shows it.
    const playbackMs = 180 - VISEME_LEAD_MS
    const mouth = mouthForFrame(TRACK, playbackMs, 0.5)
    const pose = mouthFromViseme(2, 1)
    expect(mouth.jawOpen ?? 0).toBeGreaterThan(0)
    expect(Object.keys(mouth).sort()).toEqual(Object.keys(pose).sort())
  })

  it('rounds the lips for an "oo" and closes them for an "m", which loudness cannot', () => {
    const track = [
      [0, 7],
      [200, 21],
    ] as const
    const oo = mouthForFrame(track, 50, 0.6)
    const m = mouthForFrame(track, 250, 0.6)
    expect(oo.mouthPucker ?? 0).toBeGreaterThan(0.3)
    expect(m.mouthClose ?? 0).toBeGreaterThan(0.3)
    expect(mouthFromLoudness(0.6).mouthPucker).toBeUndefined()
  })

  it('uses loudness as an amplitude multiplier on the viseme', () => {
    const quiet = mouthForFrame(TRACK, 200, 0.05).jawOpen ?? 0
    const loud = mouthForFrame(TRACK, 200, 0.9).jawOpen ?? 0
    expect(loud).toBeGreaterThan(quiet)
    // A quiet frame still shows the shape: the analyser can lag the clip.
    expect(quiet).toBeGreaterThan(0.2)
  })

  it('closes the mouth on a silence viseme even while the envelope is releasing', () => {
    expect(mouthForFrame(TRACK, 600, 0.4)).toEqual({})
  })
})

describe('viseme fallback', () => {
  it('falls back to loudness with no track', () => {
    expect(mouthForFrame(null, 120, 0.5)).toEqual(mouthFromLoudness(0.5))
    expect(mouthForFrame(undefined, 120, 0.5)).toEqual(mouthFromLoudness(0.5))
    expect(mouthForFrame([], 120, 0.5)).toEqual(mouthFromLoudness(0.5))
  })

  it('falls back to loudness when there is no playback clock', () => {
    expect(mouthForFrame(TRACK, null, 0.5)).toEqual(mouthFromLoudness(0.5))
  })

  it('falls back to loudness before the first viseme', () => {
    expect(mouthForFrame([[500, 2]], 0, 0.5)).toEqual(mouthFromLoudness(0.5))
  })

  it('accepts a well-formed wire track', () => {
    expect(
      parseVisemeTrack([
        [0, 0],
        [80, 21],
      ]),
    ).toEqual([
      [0, 0],
      [80, 21],
    ])
  })

  it.each([
    ['missing', undefined],
    ['empty', []],
    ['not a list', 'visemes'],
    ['unknown id', [[0, 42]]],
    ['non-numeric', [['0', 2]]],
    ['short pair', [[0]]],
    [
      'offsets running backwards',
      [
        [100, 2],
        [50, 6],
      ],
    ],
  ])('rejects a %s track so the avatar stays on loudness', (_label, raw) => {
    expect(parseVisemeTrack(raw)).toBeNull()
  })
})
