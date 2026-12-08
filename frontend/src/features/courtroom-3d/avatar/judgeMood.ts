import type { JudgeExpression } from './expression'

/**
 * The seam between a hearing and a face.
 *
 * Everything above this line is a generic avatar rig. Everything below is
 * courtroom meaning. This module is pure: no React, no three. That is what
 * lets the hearing feature stay ignorant of blendshapes, and the avatar stay
 * ignorant of hearings.
 */

/** What the bench is doing right now, as far as the live loop can tell. */
export interface BenchSignals {
  /** The judge panel is speaking a question through TTS. */
  speaking: boolean
  /** Counsel holds the floor and the mic is live. */
  counselSpeaking: boolean
  /** The panel is evaluating whether to interrupt. */
  deliberating: boolean
  /**
   * Most recent responsiveness score for counsel, 0–10, or null before the
   * first scored utterance. The bench's read of the argument is the only
   * honest input we have for whether it likes what it is hearing.
   */
  responsiveness: number | null
  /** The hearing is in an error or disconnected state. */
  degraded: boolean
}

export interface MoodResult {
  expression: JudgeExpression
  /** 0..1, how strongly to hold the pose. */
  intensity: number
}

const WEAK_ANSWER = 4
const STRONG_ANSWER = 7.5

/**
 * Order matters: the most specific signal wins. A judge mid-question is
 * questioning regardless of what the last score said.
 */
export function moodFromBench(signals: BenchSignals): MoodResult {
  if (signals.degraded) return { expression: 'neutral', intensity: 0.2 }

  if (signals.speaking) {
    // Asking is an active posture. Which flavour depends on how the last
    // answer landed.
    if (signals.responsiveness !== null && signals.responsiveness < WEAK_ANSWER) {
      return { expression: 'skeptical', intensity: 0.85 }
    }
    return { expression: 'attentive', intensity: 0.7 }
  }

  if (signals.deliberating) return { expression: 'thinking', intensity: 0.7 }

  if (signals.counselSpeaking) {
    if (signals.responsiveness === null) return { expression: 'attentive', intensity: 0.6 }
    if (signals.responsiveness >= STRONG_ANSWER) {
      return { expression: 'approving', intensity: 0.45 }
    }
    if (signals.responsiveness < WEAK_ANSWER) {
      return { expression: 'skeptical', intensity: 0.6 }
    }
    return { expression: 'attentive', intensity: 0.75 }
  }

  return { expression: 'neutral', intensity: 1 }
}
