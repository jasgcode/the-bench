import { describe, expect, it } from 'vitest'
import type { FloorEvent, FrameSample } from '../types'
import {
  derivePresentationMetrics,
  detectOscillations,
  floorAt,
  isFacingCamera,
  wristSpeed,
} from './metrics'
import { eyeDirectionFromBlendshapes, headAnglesFromMatrix } from './headPose'
import { summarizePresentation } from './summary'

const STEP = 250

function sample(t: number, overrides: Partial<FrameSample> = {}): FrameSample {
  return {
    t,
    face: true,
    yaw: 0,
    pitch: 0,
    eyeH: 0,
    eyeV: 0,
    nose: { x: 0.5, y: 0.4 },
    wristL: null,
    wristR: null,
    shoulderWidth: 0.4,
    shoulderTiltDeg: 0,
    ...overrides,
  }
}

/** Samples every 250 ms over [from, to). */
function frames(
  from: number,
  to: number,
  make: (t: number) => Partial<FrameSample> = () => ({}),
): FrameSample[] {
  const out: FrameSample[] = []
  for (let t = from; t < to; t += STEP) out.push(sample(t, make(t)))
  return out
}

describe('floorAt', () => {
  const events: FloorEvent[] = [
    { t: 1000, state: 'counsel' },
    { t: 5000, state: 'bench' },
  ]
  it('is idle before the first event and follows the latest event after', () => {
    expect(floorAt(events, 0)).toBe('idle')
    expect(floorAt(events, 1000)).toBe('counsel')
    expect(floorAt(events, 4999)).toBe('counsel')
    expect(floorAt(events, 9000)).toBe('bench')
  })
})

describe('isFacingCamera', () => {
  it('needs the head and the eyes to point at the camera', () => {
    expect(isFacingCamera(sample(0))).toBe(true)
    expect(isFacingCamera(sample(0, { yaw: 30 }))).toBe(false)
    expect(isFacingCamera(sample(0, { pitch: -25 }))).toBe(false)
    expect(isFacingCamera(sample(0, { eyeV: -0.7 }))).toBe(false)
    expect(isFacingCamera(sample(0, { face: false }))).toBe(false)
  })
})

describe('detectOscillations', () => {
  const series = (values: number[], step = STEP) => values.map((v, i) => ({ t: i * step, v }))

  it('counts a quick there-and-back as one nod', () => {
    const nods = detectOscillations(series([0, 0, -10, 0, 0, 0]), 6, 1600, 1200)
    expect(nods).toHaveLength(1)
    expect(nods[0]).toMatchObject({ start: 250, end: 750 })
  })

  it('counts a double nod once', () => {
    const nods = detectOscillations(series([0, -10, 0, -10, 0, 0]), 6, 1600, 1200)
    expect(nods).toHaveLength(1)
  })

  it('counts nods that are seconds apart separately', () => {
    const values = [0, -10, 0, ...Array<number>(20).fill(0), -10, 0]
    expect(detectOscillations(series(values), 6, 1600, 1200)).toHaveLength(2)
  })

  it('finds a nod long after the series began', () => {
    const values = [...Array<number>(200).fill(0), -9, 0]
    expect(detectOscillations(series(values), 6, 1600, 1200)).toHaveLength(1)
  })

  it('ignores a slow look down at notes and back', () => {
    // Down over 1.5 s, held for 2 s, back over 1.5 s.
    const values = [0, -4, -8, -12, -15, -15, -15, -15, -15, -15, -15, -12, -8, -4, 0]
    expect(detectOscillations(series(values), 6, 1600, 1200)).toHaveLength(0)
  })

  it('ignores jitter below the amplitude', () => {
    const values = [0, 2, -2, 2, -2, 1, 0, 2, -2]
    expect(detectOscillations(series(values), 6, 1600, 1200)).toHaveLength(0)
  })

  it('ignores a one-way turn that never comes back', () => {
    expect(detectOscillations(series([0, 0, -10, -10, -10, -10]), 6, 1600, 1200)).toHaveLength(0)
  })

  it('does not join a swing across a hole in the record', () => {
    const points = [
      { t: 0, v: 0 },
      { t: 250, v: -10 },
      { t: 3000, v: 0 },
    ]
    expect(detectOscillations(points, 6, 5000, 1200, 1000)).toHaveLength(0)
  })
})

describe('wristSpeed', () => {
  it('measures in shoulder-widths per second and uses the faster hand', () => {
    const a = sample(0, { wristL: { x: 0.2, y: 0.8 }, wristR: { x: 0.8, y: 0.8 } })
    const b = sample(500, { wristL: { x: 0.2, y: 0.8 }, wristR: { x: 0.8, y: 0.6 } })
    // Right wrist moved 0.2 in 0.5 s with shoulders 0.4 wide: 1 width/s.
    expect(wristSpeed(a, b)).toBeCloseTo(1)
  })

  it('is null when no hand is visible in both frames', () => {
    const a = sample(0, { wristL: { x: 0.2, y: 0.8 } })
    const b = sample(250, { wristR: { x: 0.8, y: 0.8 } })
    expect(wristSpeed(a, b)).toBeNull()
  })
})

describe('derivePresentationMetrics', () => {
  it('splits eye contact by who held the floor', () => {
    // 20 s arguing facing the camera half the time, then 20 s listening facing it.
    const speaking = frames(0, 20000, (t) => ({ yaw: t % 2000 < 1000 ? 0 : 35 }))
    const listening = frames(20000, 40000)
    const floor: FloorEvent[] = [
      { t: 0, state: 'counsel' },
      { t: 20000, state: 'bench' },
    ]
    const m = derivePresentationMetrics([...speaking, ...listening], floor, 40000)
    expect(m.camera.whileSpeaking).toBeCloseTo(0.5, 1)
    expect(m.camera.whileListening).toBeCloseTo(1, 5)
    expect(m.speakingMs).toBeCloseTo(20000, -3)
    expect(m.listeningMs).toBeCloseTo(20000, -3)
  })

  it('reports nothing for a state it barely saw', () => {
    const m = derivePresentationMetrics(frames(0, 3000), [{ t: 0, state: 'bench' }], 3000)
    expect(m.camera.whileListening).toBeNull()
    expect(m.camera.whileSpeaking).toBeNull()
  })

  it('credits nods to the bench only while the bench had the floor', () => {
    const pitchAt = (t: number) => (t === 4000 || t === 24000 ? -10 : 0)
    const samples = frames(0, 30000, (t) => ({ pitch: pitchAt(t) }))
    const floor: FloorEvent[] = [
      { t: 0, state: 'bench' },
      { t: 15000, state: 'counsel' },
    ]
    const m = derivePresentationMetrics(samples, floor, 30000)
    expect(m.nods.total).toBe(2)
    expect(m.nods.whileListening).toBe(1)
    expect(m.moments.filter((moment) => moment.kind === 'nod')).toHaveLength(1)
  })

  it('counts gesture bursts per minute of speaking', () => {
    // 60 s of argument; a hand sweeps for one second every ten seconds.
    const samples = frames(0, 60000, (t) => {
      const sweeping = t % 10000 < 1000
      const x = sweeping ? 0.3 + ((t % 1000) / 1000) * 0.4 : 0.3
      return { wristR: { x, y: 0.7 } }
    })
    const m = derivePresentationMetrics(samples, [{ t: 0, state: 'counsel' }], 60000)
    expect(m.gestures.burstsPerMinute).toBeCloseTo(6, 0)
    expect(m.gestures.handsVisible).toBeCloseTo(1)
  })

  it('flags a long look away while arguing and time out of frame', () => {
    const samples = frames(0, 30000, (t) => {
      if (t >= 5000 && t < 11000) return { yaw: 40 }
      if (t >= 20000 && t < 25000) return { face: false, nose: null }
      return {}
    })
    const m = derivePresentationMetrics(samples, [{ t: 0, state: 'counsel' }], 30000)
    const kinds = m.moments.map((moment) => moment.kind)
    expect(kinds).toContain('looked-away')
    expect(kinds).toContain('out-of-frame')
    const away = m.moments.find((moment) => moment.kind === 'looked-away')
    expect(away?.t).toBe(5000)
  })

  it('measures eye contact against time the face was visible', () => {
    const samples = frames(0, 20000, (t) => (t < 10000 ? {} : { face: false, nose: null }))
    const m = derivePresentationMetrics(samples, [{ t: 0, state: 'counsel' }], 20000)
    expect(m.camera.whileSpeaking).toBeCloseTo(1)
    expect(m.faceVisible).toBeCloseTo(0.5, 1)
  })

  it('handles an empty record', () => {
    const m = derivePresentationMetrics([], [], 0)
    expect(m.camera.overall).toBeNull()
    expect(m.moments).toEqual([])
    expect(summarizePresentation(m).map((note) => note.id)).toEqual(['too-short'])
  })
})

describe('summarizePresentation', () => {
  it('praises steady eye contact and nodding', () => {
    const samples = [
      ...frames(0, 30000),
      ...frames(30000, 60000, (t) => ({ pitch: t === 40000 ? -10 : 0 })),
    ]
    const floor: FloorEvent[] = [
      { t: 0, state: 'counsel' },
      { t: 30000, state: 'bench' },
    ]
    const notes = summarizePresentation(derivePresentationMetrics(samples, floor, 60000))
    expect(notes.find((note) => note.id === 'camera')?.tone).toBe('positive')
    expect(notes.find((note) => note.id === 'nods')?.text).toMatch(/nodded 1 time /)
  })

  it('suggests looking up when the student mostly read', () => {
    const samples = frames(0, 60000, () => ({ pitch: -30 }))
    const notes = summarizePresentation(
      derivePresentationMetrics(samples, [{ t: 0, state: 'counsel' }], 60000),
    )
    expect(notes.find((note) => note.id === 'camera')?.tone).toBe('improve')
  })
})

describe('summarizePresentation without a floor timeline', () => {
  it('describes the whole recording instead of claiming it was argument', () => {
    const notes = summarizePresentation(derivePresentationMetrics(frames(0, 30000), [], 30000))
    expect(notes.find((note) => note.id === 'camera')?.text).toMatch(/of the recording/)
    expect(notes.map((note) => note.id)).toContain('no-floor')
  })
})

describe('headAnglesFromMatrix', () => {
  it('is zero for a face looking straight at the camera', () => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const { yaw, pitch } = headAnglesFromMatrix(identity)
    expect(yaw).toBeCloseTo(0)
    expect(pitch).toBeCloseTo(0)
  })

  it('reads a 30 degree turn about the vertical axis as yaw', () => {
    const r = (30 * Math.PI) / 180
    // Rotation about Y, column-major.
    const m = [
      Math.cos(r),
      0,
      -Math.sin(r),
      0,
      0,
      1,
      0,
      0,
      Math.sin(r),
      0,
      Math.cos(r),
      0,
      0,
      0,
      0,
      1,
    ]
    const { yaw, pitch } = headAnglesFromMatrix(m)
    expect(Math.abs(yaw)).toBeCloseTo(30)
    expect(pitch).toBeCloseTo(0)
  })
})

describe('eyeDirectionFromBlendshapes', () => {
  it('averages mirrored eye names into one direction', () => {
    const { eyeH, eyeV } = eyeDirectionFromBlendshapes([
      { categoryName: 'eyeLookOutLeft', score: 0.6 },
      { categoryName: 'eyeLookInRight', score: 0.6 },
      { categoryName: 'eyeLookDownLeft', score: 0.4 },
      { categoryName: 'eyeLookDownRight', score: 0.4 },
    ])
    expect(eyeH).toBeCloseTo(0.6)
    expect(eyeV).toBeCloseTo(-0.4)
  })
})
