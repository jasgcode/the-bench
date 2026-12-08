import { BufferAttribute, SphereGeometry, type BufferGeometry } from 'three'
import type { ArkitBlendshape } from './arkit'

/**
 * A stand-in head with real ARKit morph targets.
 *
 * It will not look like a judge. The point is to make the whole pipeline
 * runnable before an asset exists. Expression, lip sync, blinking,
 * and the rig binding all exercise the same code paths they will with a real
 * GLB, so swapping the asset in is a one-line change rather than a bring-up.
 */

interface MorphSpec {
  name: ArkitBlendshape
  /** Centre of the deformation, in head-local space (+Z faces the camera). */
  anchor: readonly [number, number, number]
  /** Falloff radius. Vertices beyond this are untouched. */
  radius: number
  /** Displacement applied at full weight, at the anchor. */
  offset: readonly [number, number, number]
}

// The character faces +Z, so their left is +X. ARKit's "Left" is the
// character's left, not the viewer's.
const MORPH_SPECS: readonly MorphSpec[] = [
  { name: 'jawOpen', anchor: [0, -0.42, 0.82], radius: 0.75, offset: [0, -0.3, 0.04] },
  { name: 'mouthFunnel', anchor: [0, -0.32, 0.94], radius: 0.3, offset: [0, 0, 0.12] },
  { name: 'mouthPucker', anchor: [0, -0.32, 0.94], radius: 0.26, offset: [0, 0, 0.16] },
  { name: 'mouthSmileLeft', anchor: [0.3, -0.34, 0.85], radius: 0.28, offset: [0.08, 0.12, 0] },
  { name: 'mouthSmileRight', anchor: [-0.3, -0.34, 0.85], radius: 0.28, offset: [-0.08, 0.12, 0] },
  { name: 'mouthFrownLeft', anchor: [0.3, -0.34, 0.85], radius: 0.28, offset: [0.02, -0.12, 0] },
  { name: 'mouthFrownRight', anchor: [-0.3, -0.34, 0.85], radius: 0.28, offset: [-0.02, -0.12, 0] },
  { name: 'eyeBlinkLeft', anchor: [0.34, 0.16, 0.86], radius: 0.22, offset: [0, -0.11, 0.02] },
  { name: 'eyeBlinkRight', anchor: [-0.34, 0.16, 0.86], radius: 0.22, offset: [0, -0.11, 0.02] },
  { name: 'eyeSquintLeft', anchor: [0.34, 0.06, 0.86], radius: 0.2, offset: [0, 0.06, 0.01] },
  { name: 'eyeSquintRight', anchor: [-0.34, 0.06, 0.86], radius: 0.2, offset: [0, 0.06, 0.01] },
  { name: 'browInnerUp', anchor: [0, 0.42, 0.84], radius: 0.34, offset: [0, 0.1, 0.02] },
  { name: 'browOuterUpLeft', anchor: [0.42, 0.42, 0.76], radius: 0.28, offset: [0, 0.11, 0] },
  { name: 'browOuterUpRight', anchor: [-0.42, 0.42, 0.76], radius: 0.28, offset: [0, 0.11, 0] },
  { name: 'browDownLeft', anchor: [0.34, 0.4, 0.8], radius: 0.3, offset: [0, -0.09, 0.02] },
  { name: 'browDownRight', anchor: [-0.34, 0.4, 0.8], radius: 0.3, offset: [0, -0.09, 0.02] },
]

/** Smooth falloff: 1 at the anchor, 0 at the radius, with eased shoulders. */
function falloff(distance: number, radius: number): number {
  if (distance >= radius) return 0
  const t = 1 - distance / radius
  return t * t * (3 - 2 * t)
}

export function buildPlaceholderHeadGeometry(): BufferGeometry {
  const geometry = new SphereGeometry(1, 48, 32)
  // A head is taller than it is wide and flatter than it is deep.
  geometry.scale(0.78, 1, 0.86)

  const base = geometry.getAttribute('position')
  const morphPositions: BufferAttribute[] = []

  for (const spec of MORPH_SPECS) {
    const displaced = new Float32Array(base.count * 3)
    for (let i = 0; i < base.count; i += 1) {
      const x = base.getX(i)
      const y = base.getY(i)
      const z = base.getZ(i)
      const dx = x - spec.anchor[0]
      const dy = y - spec.anchor[1]
      const dz = z - spec.anchor[2]
      const weight = falloff(Math.sqrt(dx * dx + dy * dy + dz * dz), spec.radius)
      displaced[i * 3] = x + spec.offset[0] * weight
      displaced[i * 3 + 1] = y + spec.offset[1] * weight
      displaced[i * 3 + 2] = z + spec.offset[2] * weight
    }
    const attribute = new BufferAttribute(displaced, 3)
    // Mesh.updateMorphTargets() builds morphTargetDictionary from these names,
    // which is how the rig finds the shapes by their ARKit name.
    attribute.name = spec.name
    morphPositions.push(attribute)
  }

  geometry.morphAttributes.position = morphPositions
  // Absolute targets, not deltas: the arrays above are full positions.
  geometry.morphTargetsRelative = false
  return geometry
}
