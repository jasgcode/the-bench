import { clampWeight, type BlendshapeWeights } from './arkit'

/**
 * Involuntary motion.
 *
 * A face that holds perfectly still reads as dead long before it reads as
 * calm. Blinks and micro-saccades cost almost nothing and do more for
 * believability than another 10k polygons.
 */

const BLINK_DURATION_SECONDS = 0.14
/** Resting humans blink every 2–8s; the bench listening intently blinks less. */
const BLINK_MIN_GAP_SECONDS = 2.2
const BLINK_MAX_GAP_SECONDS = 7.5

export interface IdleState {
  /** Seconds until the next blink begins. */
  nextBlinkIn: number
  /** Seconds elapsed inside the current blink, or null when the eyes are open. */
  blinkElapsed: number | null
  /** Current gaze offset, in ARKit eyeLook weights. */
  gazeX: number
  gazeY: number
  nextSaccadeIn: number
}

export type RandomSource = () => number

export function createIdleState(random: RandomSource = Math.random): IdleState {
  return {
    nextBlinkIn: blinkGap(random),
    blinkElapsed: null,
    gazeX: 0,
    gazeY: 0,
    nextSaccadeIn: saccadeGap(random),
  }
}

function blinkGap(random: RandomSource): number {
  return BLINK_MIN_GAP_SECONDS + random() * (BLINK_MAX_GAP_SECONDS - BLINK_MIN_GAP_SECONDS)
}

function saccadeGap(random: RandomSource): number {
  return 0.6 + random() * 2.4
}

/**
 * Advance the idle simulation. Returns the same object mutated, because this
 * runs every frame and allocating a new state object 60 times a second is the
 * kind of garbage that shows up as jank.
 */
export function advanceIdle(
  state: IdleState,
  deltaSeconds: number,
  random: RandomSource = Math.random,
): IdleState {
  if (state.blinkElapsed !== null) {
    state.blinkElapsed += deltaSeconds
    if (state.blinkElapsed >= BLINK_DURATION_SECONDS) {
      state.blinkElapsed = null
      state.nextBlinkIn = blinkGap(random)
    }
  } else {
    state.nextBlinkIn -= deltaSeconds
    // Carry the overshoot into the blink rather than dropping it, so blinks
    // last their stated duration instead of a duration plus a frame.
    if (state.nextBlinkIn <= 0) state.blinkElapsed = -state.nextBlinkIn
  }

  state.nextSaccadeIn -= deltaSeconds
  if (state.nextSaccadeIn <= 0) {
    // Small offsets only. Eyes darting across the full range look frantic,
    // not alive.
    state.gazeX = (random() * 2 - 1) * 0.22
    state.gazeY = (random() * 2 - 1) * 0.12
    state.nextSaccadeIn = saccadeGap(random)
  }

  return state
}

/** Blink curve: closes faster than it opens, the way a real lid moves. */
function blinkCurve(elapsed: number): number {
  const t = clampWeight(elapsed / BLINK_DURATION_SECONDS)
  return t < 0.4 ? t / 0.4 : 1 - (t - 0.4) / 0.6
}

export function idleWeights(state: IdleState): BlendshapeWeights {
  const weights: BlendshapeWeights = {}

  if (state.blinkElapsed !== null) {
    const lid = clampWeight(blinkCurve(state.blinkElapsed))
    weights.eyeBlinkLeft = lid
    weights.eyeBlinkRight = lid
  }

  // ARKit splits gaze across four unidirectional shapes per eye; a positive
  // gazeX means the subject looks to their left.
  if (state.gazeX > 0) {
    weights.eyeLookOutLeft = clampWeight(state.gazeX)
    weights.eyeLookInRight = clampWeight(state.gazeX)
  } else if (state.gazeX < 0) {
    weights.eyeLookInLeft = clampWeight(-state.gazeX)
    weights.eyeLookOutRight = clampWeight(-state.gazeX)
  }

  if (state.gazeY > 0) {
    weights.eyeLookUpLeft = clampWeight(state.gazeY)
    weights.eyeLookUpRight = clampWeight(state.gazeY)
  } else if (state.gazeY < 0) {
    weights.eyeLookDownLeft = clampWeight(-state.gazeY)
    weights.eyeLookDownRight = clampWeight(-state.gazeY)
  }

  return weights
}
