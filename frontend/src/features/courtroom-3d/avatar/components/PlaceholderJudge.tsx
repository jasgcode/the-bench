import { useEffect, useRef } from 'react'
import { Mesh, MeshStandardMaterial, type Group } from 'three'
import { buildPlaceholderHeadGeometry } from '../placeholderGeometry'
import { useFaceAnimation, type FaceAnimationInput } from '../hooks/useFaceAnimation'

/**
 * The avatar that ships until a real asset does.
 *
 * Deliberately abstract rather than a bad likeness: a rough attempt at a human
 * face is worse than an obvious stand-in. What matters is that it carries real
 * ARKit morph targets, so every expression, blink, and lip-sync path is
 * exercised for real and swapping in a GLB changes one component, not the rig.
 */
export function PlaceholderJudge({ animation }: { animation: FaceAnimationInput }) {
  const group = useRef<Group>(null)

  // The head is attached imperatively rather than rendered as JSX. Two reasons:
  // three's Mesh constructor is what wires morphTargetInfluences up from the
  // geometry, and a mesh that reaches the renderer before that has happened
  // crashes the morph pass; and owning creation, attachment, and disposal in
  // one effect keeps StrictMode's mount/unmount/mount from handing the second
  // mount a geometry the first mount already freed.
  useEffect(() => {
    const parent = group.current
    if (!parent) return undefined

    const geometry = buildPlaceholderHeadGeometry()
    const material = new MeshStandardMaterial({
      color: '#c9a892',
      roughness: 0.72,
      metalness: 0.02,
    })
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = true
    parent.add(mesh)

    return () => {
      parent.remove(mesh)
      geometry.dispose()
      material.dispose()
    }
  }, [])

  useFaceAnimation(group, animation)

  return (
    <group ref={group}>
      {/* Eyes read as attention even on an abstract head, and give the gaze
          shapes something visible to move. */}
      <mesh position={[0.32, 0.14, 0.76]} castShadow>
        <sphereGeometry args={[0.1, 24, 16]} />
        <meshStandardMaterial color="#2a2433" roughness={0.25} />
      </mesh>
      <mesh position={[-0.32, 0.14, 0.76]} castShadow>
        <sphereGeometry args={[0.1, 24, 16]} />
        <meshStandardMaterial color="#2a2433" roughness={0.25} />
      </mesh>

      {/* Shoulders and robe: the silhouette is most of what makes this read as
          a judge rather than a floating head. */}
      <mesh position={[0, -1.62, 0]} castShadow receiveShadow>
        <capsuleGeometry args={[0.62, 0.7, 8, 24]} />
        <meshStandardMaterial color="#1d1a24" roughness={0.88} />
      </mesh>
    </group>
  )
}
