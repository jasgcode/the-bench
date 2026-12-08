import { describe, expect, it } from 'vitest'
import { advanceIdle, createIdleState, idleWeights } from './idle'

/** Deterministic stand-in for Math.random so blink timing is assertable. */
function fixedRandom(value: number) {
  return () => value
}

describe('idle motion', () => {
  it('blinks fully closed, then reopens the eyes', () => {
    const random = fixedRandom(0) // shortest gap, 2.2s
    const state = createIdleState(random)
    const frame = 1 / 60

    // Nothing before the gap elapses.
    for (let t = 0; t < 2; t += frame) advanceIdle(state, frame, random)
    expect(idleWeights(state).eyeBlinkLeft).toBeUndefined()

    let peak = 0
    let bothLidsMatched = true
    for (let t = 0; t < 0.5; t += frame) {
      advanceIdle(state, frame, random)
      const weights = idleWeights(state)
      peak = Math.max(peak, weights.eyeBlinkLeft ?? 0)
      if (weights.eyeBlinkLeft !== weights.eyeBlinkRight) bothLidsMatched = false
    }

    // Frames rarely land exactly on the 56ms apex of a 140ms blink, so the
    // sampled peak sits just under 1. Anything this high reads as closed.
    expect(peak).toBeGreaterThan(0.85)
    expect(bothLidsMatched).toBe(true)
    // And the eyes are open again on the far side of it.
    expect(state.blinkElapsed).toBeNull()
    expect(idleWeights(state).eyeBlinkLeft).toBeUndefined()
  })

  it('splits gaze across the correct unidirectional shapes', () => {
    const state = createIdleState(fixedRandom(0))

    state.gazeX = 0.2
    const left = idleWeights(state)
    expect(left.eyeLookOutLeft).toBeCloseTo(0.2)
    expect(left.eyeLookInRight).toBeCloseTo(0.2)
    expect(left.eyeLookInLeft).toBeUndefined()

    state.gazeX = -0.2
    const right = idleWeights(state)
    expect(right.eyeLookInLeft).toBeCloseTo(0.2)
    expect(right.eyeLookOutRight).toBeCloseTo(0.2)
  })

  it('keeps saccades small enough to read as alive rather than frantic', () => {
    const random = fixedRandom(1) // extreme end of the range
    const state = createIdleState(random)
    advanceIdle(state, 5, random)
    expect(Math.abs(state.gazeX)).toBeLessThanOrEqual(0.22)
    expect(Math.abs(state.gazeY)).toBeLessThanOrEqual(0.12)
  })
})
