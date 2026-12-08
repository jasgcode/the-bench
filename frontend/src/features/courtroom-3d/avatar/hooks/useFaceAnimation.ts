import { useFrame } from '@react-three/fiber'
import { useRef, type RefObject } from 'react'
import type { Object3D } from 'three'
import type { BlendshapeWeights } from '../arkit'
import {
  dampWeights,
  layerWeights,
  resolveExpressionWeights,
  type JudgeExpression,
} from '../expression'
import { advanceIdle, createIdleState, idleWeights } from '../idle'
import { RigBinder } from '../rig'
import { mouthForFrame, mouthFromViseme, visemeIntensity, type VisemeId } from '../speech'
import { useSpeechEnvelope } from './useSpeechEnvelope'

export interface FaceAnimationInput {
  expression: JudgeExpression
  intensity: number
  /** Drive the mouth from spoken bench audio. */
  lipSync: boolean
  /**
   * Force a viseme, overriding the playing clip's track. Without either, the
   * mouth follows the loudness envelope, which cannot tell one vowel from
   * another.
   */
  viseme?: VisemeId | null
  /** Freeze blinks, saccades, and mouth motion for prefers-reduced-motion. */
  reducedMotion: boolean
}

/**
 * One render loop for the whole face.
 *
 * Layers, in order: the held expression, then involuntary idle motion, then
 * speech on top. Everything is damped on the way to the rig so no weight ever
 * jumps, which is most of what separates a face from a puppet.
 */
export function useFaceAnimation(rootRef: RefObject<Object3D | null>, input: FaceAnimationInput) {
  const binder = useRef(new RigBinder())
  const current = useRef<BlendshapeWeights>({})
  const idle = useRef(createIdleState())
  const { sample, playback } = useSpeechEnvelope(input.lipSync && !input.reducedMotion)

  useFrame((_state, delta) => {
    // Read through the ref every frame: the model mounts after the first
    // render, and a ref assignment does not re-run this hook.
    const root = rootRef.current
    if (!root) return
    // Guard against the long delta a backgrounded tab produces on return,
    // which would otherwise fire every queued blink at once.
    const dt = Math.min(delta, 0.1)

    const face = binder.current.resolve(root, dt)
    if (!face) return

    let target = resolveExpressionWeights(input.expression, input.intensity)

    if (!input.reducedMotion) {
      target = layerWeights(target, idleWeights(advanceIdle(idle.current, dt)))

      const loudness = sample(dt)
      if (input.lipSync) {
        let mouth: BlendshapeWeights
        if (input.viseme != null) {
          mouth = mouthFromViseme(input.viseme, visemeIntensity(loudness))
        } else {
          const { track, ms } = playback()
          mouth = mouthForFrame(track, ms, loudness)
        }
        target = layerWeights(target, mouth)
      }
    }

    current.current = dampWeights(current.current, target, 14, dt)
    face.apply(current.current)
  })
}
