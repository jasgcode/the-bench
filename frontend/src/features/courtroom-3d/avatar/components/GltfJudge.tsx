import { useLoader } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Group } from 'three'
import { useFaceAnimation, type FaceAnimationInput } from '../hooks/useFaceAnimation'
import { FaceRig } from '../rig'

/**
 * A real avatar: any GLB carrying ARKit-named morph targets.
 *
 * The preset faces in `judgeFaces.ts` ship the full 52-shape ARKit set under
 * exactly these names. Character Creator and MetaHuman exports work too. See
 * the feature README for the asset contract.
 */
export function GltfJudge({ url, animation }: { url: string; animation: FaceAnimationInput }) {
  const group = useRef<Group>(null)
  const { scene } = useLoader(GLTFLoader, url)

  useEffect(() => {
    scene.traverse((node) => {
      // Thin rims under a single key light throw hard curves across the cheek
      // that read as scars, so the presets' glasses and earrings cast none.
      node.castShadow = !/glasses|earrings/.test(node.name)
      node.receiveShadow = true
    })
    // A model with no morph targets will render and never move a muscle. Say
    // so once rather than leaving someone to wonder why expressions do nothing.
    if (import.meta.env.DEV && FaceRig.fromObject(scene).isEmpty) {
      console.warn(
        `[avatar] ${url} exposes no ARKit morph targets; expressions and lip sync will not animate`,
      )
    }
  }, [scene, url])

  useFaceAnimation(group, animation)

  return (
    <group ref={group}>
      <primitive object={scene} />
    </group>
  )
}
