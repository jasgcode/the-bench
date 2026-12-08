import type {
  FloorEvent,
  FloorState,
  FrameSample,
  Moment,
  PresentationMetrics,
  Share,
} from '../types'

/**
 * Thresholds for every heuristic in one place. These are judgement calls, not
 * measurements: a webcam above a laptop screen cannot tell "looking at the
 * judge on screen" from "looking just below the camera" with any precision,
 * which is why the windows are generous and the copy says "toward the camera".
 */
export const COACH_THRESHOLDS = {
  /** Head within this many degrees of the camera axis counts as facing it. */
  faceYawDeg: 18,
  facePitchDeg: 18,
  /** Eyes this far off centre (blendshape units) count as looking elsewhere. */
  eyeOffCentre: 0.45,
  /** A nod or shake is a there-and-back swing of at least this size... */
  nodAmplitudeDeg: 6,
  shakeAmplitudeDeg: 9,
  /** ...completed this quickly. Slower is looking at notes, not nodding. */
  oscillationMaxMs: 1600,
  /** Pivots this close together are one nod, not several. */
  oscillationMergeMs: 1200,
  /** Wrist speed, in shoulder-widths per second, that counts as gesturing. */
  gestureSpeed: 0.6,
  /** Gesturing samples closer than this belong to one burst. */
  gestureBurstGapMs: 1000,
  shoulderTiltDeg: 7,
  /** Nose inside this horizontal band counts as centred in frame. */
  centeredMin: 0.25,
  centeredMax: 0.75,
  /** Sample gaps longer than this are holes in the record, not slow motion. */
  maxSampleGapMs: 1000,
  /** Less time than this in a state and its share is not reported. */
  minMeasuredMs: 8000,
  lookedAwayMinMs: 4000,
  outOfFrameMinMs: 3000,
  steadyEyeContactMinMs: 20000,
  maxMoments: 24,
} as const

type Thresholds = typeof COACH_THRESHOLDS

/** The floor state in force at time `t`. Events must be sorted by time. */
export function floorAt(events: readonly FloorEvent[], t: number): FloorState {
  let state: FloorState = 'idle'
  for (const event of events) {
    if (event.t > t) break
    state = event.state
  }
  return state
}

export function isFacingCamera(sample: FrameSample, th: Thresholds = COACH_THRESHOLDS): boolean {
  if (!sample.face) return false
  return (
    Math.abs(sample.yaw) <= th.faceYawDeg &&
    Math.abs(sample.pitch) <= th.facePitchDeg &&
    Math.abs(sample.eyeH) <= th.eyeOffCentre &&
    Math.abs(sample.eyeV) <= th.eyeOffCentre
  )
}

/**
 * How much time each sample stands for: the gap to the next sample, capped so
 * that a stall in the analyser does not stretch one frame across a minute. The
 * last sample borrows its predecessor's gap.
 */
export function sampleWeights(samples: readonly FrameSample[], maxGapMs: number): number[] {
  return samples.map((sample, index) => {
    const next = samples[index + 1]
    const prev = samples[index - 1]
    const gap = next ? next.t - sample.t : prev ? sample.t - prev.t : 0
    return Math.max(0, Math.min(gap, maxGapMs))
  })
}

export interface Oscillation {
  /** Start of the swing out, ms. */
  start: number
  /** When the swing back was confirmed, ms. */
  end: number
  /** Swings merged into this episode. */
  swings: number
}

/**
 * There-and-back head movements in one angle series: nods (pitch) or shakes
 * (yaw).
 *
 * A sample is a turning point when the angle reached it from at least
 * `amplitude` away, left it again by at least `amplitude`, and did both
 * within `maxMs`, with nothing more extreme in between. The amplitude ignores
 * landmark jitter; the time limit separates a nod from a slow glance down at
 * notes and back. Turning points close together merge into one episode, so a
 * double nod counts once.
 */
export function detectOscillations(
  series: ReadonlyArray<{ t: number; v: number }>,
  amplitude: number,
  maxMs: number,
  mergeMs: number,
  maxGapMs: number = COACH_THRESHOLDS.maxSampleGapMs,
): Oscillation[] {
  const pivots: Array<{ start: number; end: number }> = []

  series.forEach((pivot, i) => {
    for (const sign of [1, -1] as const) {
      // Walk back to the most recent point the swing started from.
      let start: number | null = null
      for (let j = i - 1; j >= 0; j--) {
        const point = series[j]
        const after = series[j + 1]
        if (!point || !after || after.t - point.t > maxGapMs || pivot.t - point.t > maxMs) break
        if (sign * (point.v - pivot.v) > 0) break // something more extreme: not the pivot
        if (sign * (pivot.v - point.v) >= amplitude) {
          start = point.t
          break
        }
      }
      if (start === null) continue
      for (let k = i + 1; k < series.length; k++) {
        const point = series[k]
        const before = series[k - 1]
        if (!point || !before || point.t - before.t > maxGapMs || point.t - start > maxMs) break
        if (sign * (point.v - pivot.v) > 0) break
        if (sign * (pivot.v - point.v) >= amplitude) {
          pivots.push({ start, end: point.t })
          break
        }
      }
    }
  })

  pivots.sort((a, b) => a.start - b.start)
  const episodes: Oscillation[] = []
  for (const pivot of pivots) {
    const last = episodes[episodes.length - 1]
    if (last && pivot.start - last.end <= mergeMs) {
      last.end = Math.max(last.end, pivot.end)
      last.swings += 1
    } else {
      episodes.push({ start: pivot.start, end: pivot.end, swings: 1 })
    }
  }
  return episodes
}

/** Runs of consecutive samples matching `predicate`, as [start, end] ms. */
function runsWhere(
  samples: readonly FrameSample[],
  predicate: (sample: FrameSample) => boolean,
  maxGapMs: number,
): Array<{ start: number; end: number }> {
  const runs: Array<{ start: number; end: number }> = []
  let open: { start: number; end: number } | null = null
  let previous: FrameSample | undefined
  for (const sample of samples) {
    const gapBroken = previous !== undefined && sample.t - previous.t > maxGapMs
    if (predicate(sample) && !gapBroken) {
      if (open) open.end = sample.t
      else open = { start: sample.t, end: sample.t }
    } else {
      if (open) runs.push(open)
      open = predicate(sample) ? { start: sample.t, end: sample.t } : null
    }
    previous = sample
  }
  if (open) runs.push(open)
  return runs
}

/** Wrist speed between two samples, in shoulder-widths per second. */
export function wristSpeed(a: FrameSample, b: FrameSample): number | null {
  const dtSec = (b.t - a.t) / 1000
  const scale = b.shoulderWidth ?? a.shoulderWidth
  if (dtSec <= 0 || !scale) return null
  let fastest: number | null = null
  for (const [from, to] of [
    [a.wristL, b.wristL],
    [a.wristR, b.wristR],
  ] as const) {
    if (!from || !to) continue
    const speed = Math.hypot(to.x - from.x, to.y - from.y) / scale / dtSec
    fastest = fastest === null ? speed : Math.max(fastest, speed)
  }
  return fastest
}

function share(numerator: number, denominator: number, minMs: number): Share {
  return denominator >= minMs ? numerator / denominator : null
}

/**
 * Turn the sampled frames and the floor timeline into the numbers and moments
 * the review shows. Pure, so it can be tested without a camera.
 */
export function derivePresentationMetrics(
  samples: readonly FrameSample[],
  floor: readonly FloorEvent[],
  durationMs: number,
  th: Thresholds = COACH_THRESHOLDS,
): PresentationMetrics {
  const sorted = [...samples].sort((a, b) => a.t - b.t)
  const events = [...floor].sort((a, b) => a.t - b.t)
  const weights = sampleWeights(sorted, th.maxSampleGapMs)
  const states = sorted.map((sample) => floorAt(events, sample.t))

  const total = { all: 0, face: 0, facing: 0, hands: 0, level: 0, levelBase: 0 }
  const centered = { hit: 0, base: 0 }
  const speaking = { all: 0, face: 0, facing: 0, gesturing: 0, handsPairs: 0 }
  const listening = { all: 0, face: 0, facing: 0 }

  sorted.forEach((sample, index) => {
    const weight = weights[index] ?? 0
    const state = states[index]
    const facing = isFacingCamera(sample, th)
    total.all += weight
    if (sample.face) total.face += weight
    if (facing) total.facing += weight
    if (sample.wristL || sample.wristR) total.hands += weight
    if (sample.shoulderTiltDeg !== null) {
      total.levelBase += weight
      if (Math.abs(sample.shoulderTiltDeg) <= th.shoulderTiltDeg) total.level += weight
    }
    if (sample.nose) {
      centered.base += weight
      if (sample.nose.x >= th.centeredMin && sample.nose.x <= th.centeredMax) centered.hit += weight
    }
    if (state === 'counsel') {
      speaking.all += weight
      if (sample.face) speaking.face += weight
      if (facing) speaking.facing += weight
      const next = sorted[index + 1]
      if (next && next.t - sample.t <= th.maxSampleGapMs) {
        const speed = wristSpeed(sample, next)
        if (speed !== null) {
          speaking.handsPairs += weight
          if (speed >= th.gestureSpeed) speaking.gesturing += weight
        }
      }
    } else if (state === 'bench') {
      listening.all += weight
      if (sample.face) listening.face += weight
      if (facing) listening.facing += weight
    }
  })

  // Gesture bursts while speaking: runs of fast wrist movement.
  let bursts = 0
  let lastGestureAt = -Infinity
  sorted.forEach((sample, index) => {
    const next = sorted[index + 1]
    if (!next || states[index] !== 'counsel' || next.t - sample.t > th.maxSampleGapMs) return
    const speed = wristSpeed(sample, next)
    if (speed === null || speed < th.gestureSpeed) return
    if (sample.t - lastGestureAt > th.gestureBurstGapMs) bursts += 1
    lastGestureAt = next.t
  })

  const faceSamples = sorted.filter((sample) => sample.face)
  const nods = detectOscillations(
    faceSamples.map((s) => ({ t: s.t, v: s.pitch })),
    th.nodAmplitudeDeg,
    th.oscillationMaxMs,
    th.oscillationMergeMs,
    th.maxSampleGapMs,
  )
  const shakes = detectOscillations(
    faceSamples.map((s) => ({ t: s.t, v: s.yaw })),
    th.shakeAmplitudeDeg,
    th.oscillationMaxMs,
    th.oscillationMergeMs,
    th.maxSampleGapMs,
  )

  const moments = collectMoments(sorted, events, nods, shakes, th)
  const speakingMinutes = speaking.handsPairs / 60000

  return {
    durationMs,
    analyzedMs: total.all,
    speakingMs: speaking.all,
    listeningMs: listening.all,
    faceVisible: share(total.face, total.all, th.minMeasuredMs),
    camera: {
      // Facing the camera is measured against time the face was in frame;
      // leaving the frame is reported on its own.
      overall: share(total.facing, total.face, th.minMeasuredMs),
      whileSpeaking: share(speaking.facing, speaking.face, th.minMeasuredMs),
      whileListening: share(listening.facing, listening.face, th.minMeasuredMs),
    },
    nods: {
      total: nods.length,
      whileListening: nods.filter((n) => floorAt(events, n.start) === 'bench').length,
    },
    shakes: {
      total: shakes.length,
      whileListening: shakes.filter((s) => floorAt(events, s.start) === 'bench').length,
    },
    gestures: {
      handsVisible: share(total.hands, total.all, th.minMeasuredMs),
      activeWhileSpeaking: share(speaking.gesturing, speaking.handsPairs, th.minMeasuredMs),
      burstsPerMinute: speaking.handsPairs >= th.minMeasuredMs ? bursts / speakingMinutes : null,
    },
    posture: {
      shouldersLevel: share(total.level, total.levelBase, th.minMeasuredMs),
      centered: share(centered.hit, centered.base, th.minMeasuredMs),
    },
    moments,
  }
}

function collectMoments(
  samples: readonly FrameSample[],
  events: readonly FloorEvent[],
  nods: readonly Oscillation[],
  shakes: readonly Oscillation[],
  th: Thresholds,
): Moment[] {
  const moments: Moment[] = []
  const gap = th.maxSampleGapMs

  for (const run of runsWhere(samples, (s) => !s.face, gap)) {
    if (run.end - run.start < th.outOfFrameMinMs) continue
    moments.push({
      t: run.start,
      durationMs: run.end - run.start,
      kind: 'out-of-frame',
      floor: floorAt(events, run.start),
      label: 'Your face left the frame',
      tone: 'improve',
    })
  }

  const speakingSamples = samples.filter((s) => floorAt(events, s.t) === 'counsel')
  for (const run of runsWhere(speakingSamples, (s) => s.face && !isFacingCamera(s, th), gap)) {
    if (run.end - run.start < th.lookedAwayMinMs) continue
    moments.push({
      t: run.start,
      durationMs: run.end - run.start,
      kind: 'looked-away',
      floor: 'counsel',
      label: 'Looked away from the camera while arguing',
      tone: 'improve',
    })
  }
  for (const run of runsWhere(speakingSamples, (s) => isFacingCamera(s, th), gap)) {
    if (run.end - run.start < th.steadyEyeContactMinMs) continue
    moments.push({
      t: run.start,
      durationMs: run.end - run.start,
      kind: 'steady-eye-contact',
      floor: 'counsel',
      label: 'Steady eye contact while arguing',
      tone: 'positive',
    })
  }

  for (const nod of nods) {
    const floor = floorAt(events, nod.start)
    if (floor !== 'bench') continue
    moments.push({
      t: nod.start,
      durationMs: nod.end - nod.start,
      kind: 'nod',
      floor,
      label: 'Nodded while the bench was speaking',
      tone: 'positive',
    })
  }
  for (const shake of shakes) {
    const floor = floorAt(events, shake.start)
    if (floor !== 'bench') continue
    moments.push({
      t: shake.start,
      durationMs: shake.end - shake.start,
      kind: 'shake',
      floor,
      label: 'Shook your head while the bench was speaking',
      tone: 'neutral',
    })
  }

  moments.sort((a, b) => a.t - b.t)
  if (moments.length <= th.maxMoments) return moments
  // Keep the things worth fixing first, then the longest of the rest, and
  // show the survivors in time order.
  const rank = { improve: 0, neutral: 1, positive: 2 } as const
  return [...moments]
    .sort((a, b) => rank[a.tone] - rank[b.tone] || b.durationMs - a.durationMs)
    .slice(0, th.maxMoments)
    .sort((a, b) => a.t - b.t)
}
