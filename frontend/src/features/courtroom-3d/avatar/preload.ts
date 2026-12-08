import { useLoader } from '@react-three/fiber'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * Warm the model cache before the avatar panel mounts.
 *
 * A judge that pops in three seconds after the hearing starts is worse than
 * one that was always there. A caller that knows the avatar is coming, the
 * setup screen for instance, can pay the download early. This pulls three and
 * the loader in with it, so only call it once the user has opted in.
 */
export function preloadJudgeModel(url: string): void {
  useLoader.preload(GLTFLoader, url)
}
