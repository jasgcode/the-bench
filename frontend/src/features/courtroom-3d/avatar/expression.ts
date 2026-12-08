import { blendshapeEntries, blendshapeNames, clampWeight, type BlendshapeWeights } from './arkit'

/**
 * The bench's emotional register. These are judicial postures, not the usual
 * six universal emotions: a judge on the record is attentive, skeptical, or
 * unconvinced far more often than they are happy or afraid.
 */
export type JudgeExpression =
  | 'neutral'
  | 'attentive'
  | 'skeptical'
  | 'concerned'
  | 'approving'
  | 'stern'
  | 'thinking'

/**
 * Poses are deliberately understated. A realistic face reads at low weights;
 * anything above ~0.6 on a single shape looks like a cartoon, and stacking
 * several at full weight is what makes avatars land in the uncanny valley.
 */
export const EXPRESSION_POSES: Record<JudgeExpression, BlendshapeWeights> = {
  neutral: {},
  attentive: {
    browInnerUp: 0.14,
    browOuterUpLeft: 0.1,
    browOuterUpRight: 0.1,
    eyeWideLeft: 0.12,
    eyeWideRight: 0.12,
  },
  skeptical: {
    // Asymmetry is the whole tell. A matched pair of raised brows reads as
    // surprise; one brow up and the opposite lid tightened reads as doubt.
    browOuterUpLeft: 0.42,
    browDownRight: 0.3,
    eyeSquintRight: 0.26,
    mouthPressLeft: 0.18,
    mouthLeft: 0.12,
  },
  concerned: {
    browInnerUp: 0.4,
    browDownLeft: 0.16,
    browDownRight: 0.16,
    mouthFrownLeft: 0.2,
    mouthFrownRight: 0.2,
    mouthShrugLower: 0.14,
  },
  approving: {
    mouthSmileLeft: 0.28,
    mouthSmileRight: 0.28,
    cheekSquintLeft: 0.22,
    cheekSquintRight: 0.22,
    // Real smiles reach the eyes. Without the lid tightening this reads as
    // polite disinterest.
    eyeSquintLeft: 0.18,
    eyeSquintRight: 0.18,
  },
  stern: {
    browDownLeft: 0.38,
    browDownRight: 0.38,
    eyeSquintLeft: 0.2,
    eyeSquintRight: 0.2,
    mouthPressLeft: 0.3,
    mouthPressRight: 0.3,
    noseSneerLeft: 0.08,
    noseSneerRight: 0.08,
  },
  thinking: {
    browInnerUp: 0.22,
    browDownLeft: 0.2,
    eyeLookUpLeft: 0.18,
    eyeLookUpRight: 0.18,
    mouthPucker: 0.16,
    mouthLeft: 0.1,
  },
}

/** Scale a pose by intensity, so one expression covers "a flicker" to "fully held". */
export function resolveExpressionWeights(
  expression: JudgeExpression,
  intensity = 1,
): BlendshapeWeights {
  const pose = EXPRESSION_POSES[expression]
  const scale = clampWeight(intensity)
  const out: BlendshapeWeights = {}
  for (const [name, weight] of blendshapeEntries(pose)) {
    out[name] = clampWeight(weight * scale)
  }
  return out
}

/** Linear crossfade, used to move between two poses over a transition. */
export function blendWeights(
  from: BlendshapeWeights,
  to: BlendshapeWeights,
  t: number,
): BlendshapeWeights {
  const mix = clampWeight(t)
  const out: BlendshapeWeights = {}
  for (const name of blendshapeNames(from, to)) {
    const a = from[name] ?? 0
    const b = to[name] ?? 0
    out[name] = clampWeight(a + (b - a) * mix)
  }
  return out
}

/**
 * Additive layering, for shapes that ride on top of an expression rather than
 * replacing it. Speech over a held brow, a blink over a squint. Takes the
 * larger of the two per shape rather than summing, so a jaw already open for
 * an expression is not driven past the rig's intent by a loud syllable.
 */
export function layerWeights(base: BlendshapeWeights, over: BlendshapeWeights): BlendshapeWeights {
  const out: BlendshapeWeights = { ...base }
  for (const [name, weight] of blendshapeEntries(over)) {
    out[name] = clampWeight(Math.max(out[name] ?? 0, weight))
  }
  return out
}

/**
 * Frame-rate independent exponential smoothing.
 *
 * `lambda` is the rate constant: higher converges faster. Snapping weights
 * straight to their target is what makes an avatar look like a puppet, so
 * every value the rig receives goes through this.
 */
export function dampWeights(
  current: BlendshapeWeights,
  target: BlendshapeWeights,
  lambda: number,
  deltaSeconds: number,
): BlendshapeWeights {
  const alpha = 1 - Math.exp(-Math.max(0, lambda) * Math.max(0, deltaSeconds))
  const out: BlendshapeWeights = {}
  for (const name of blendshapeNames(current, target)) {
    const from = current[name] ?? 0
    const to = target[name] ?? 0
    const next = from + (to - from) * alpha
    // Collapse the long tail so weights settle exactly at rest instead of
    // hovering at 1e-8 forever and keeping the rig dirty every frame.
    out[name] = Math.abs(next - to) < 0.001 ? to : clampWeight(next)
  }
  return out
}
