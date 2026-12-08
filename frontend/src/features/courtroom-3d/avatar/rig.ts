import type { Mesh, Object3D } from 'three'
import {
  clampWeight,
  normalizeBlendshapeName,
  type ArkitBlendshape,
  type BlendshapeWeights,
} from './arkit'

interface MorphBinding {
  mesh: Mesh
  index: number
}

function hasMorphTargets(node: Object3D): node is Mesh {
  const mesh = node as Mesh
  return (
    mesh.isMesh === true &&
    mesh.morphTargetDictionary !== undefined &&
    mesh.morphTargetInfluences !== undefined
  )
}

/**
 * Binds ARKit blendshape names to the morph targets of a loaded model.
 *
 * A realistic head is never one mesh. A MakeHuman preset face carries the
 * same `jawOpen` on the face, the teeth, and the tongue, and `eyeBlinkLeft`
 * on the face and the lashes, and driving only the face leaves the teeth
 * behind when the mouth opens. So a name maps to
 * every matching target across the whole subtree.
 */
export class FaceRig {
  private readonly bindings = new Map<ArkitBlendshape, MorphBinding[]>()

  private constructor(bindings: Map<ArkitBlendshape, MorphBinding[]>) {
    this.bindings = bindings
  }

  static fromObject(root: Object3D): FaceRig {
    const bindings = new Map<ArkitBlendshape, MorphBinding[]>()
    root.traverse((node) => {
      if (!hasMorphTargets(node)) return
      const dictionary = node.morphTargetDictionary
      if (!dictionary) return
      for (const [rawName, index] of Object.entries(dictionary)) {
        const name = normalizeBlendshapeName(rawName)
        if (name === null) continue
        const existing = bindings.get(name)
        if (existing) existing.push({ mesh: node, index })
        else bindings.set(name, [{ mesh: node, index }])
      }
    })
    return new FaceRig(bindings)
  }

  /** Which ARKit shapes this model can actually drive. */
  get available(): ReadonlySet<ArkitBlendshape> {
    return new Set(this.bindings.keys())
  }

  get isEmpty(): boolean {
    return this.bindings.size === 0
  }

  /**
   * Push a full set of weights. Shapes absent from *weights* are driven to
   * zero: the caller owns the whole face each frame, so a pose that stops
   * being requested releases instead of sticking.
   */
  apply(weights: BlendshapeWeights): void {
    for (const [name, targets] of this.bindings) {
      const weight = clampWeight(weights[name] ?? 0)
      for (const { mesh, index } of targets) {
        const influences = mesh.morphTargetInfluences
        if (influences) influences[index] = weight
      }
    }
  }

  /** Release every bound shape. Used when the avatar unmounts or is disabled. */
  reset(): void {
    this.apply({})
  }
}

/**
 * Keeps a `FaceRig` bound to whatever is currently in the scene graph.
 *
 * The subtlety this exists for: the face is not there on the first frame. A
 * GLB resolves through Suspense, and even the placeholder head is built in an
 * effect. A binder that caches the first result it gets binds against a
 * half-built graph, finds no morph targets, and the avatar never animates.
 * It fails silently, because an empty rig looks exactly like a model that has
 * no shapes.
 *
 * So an empty rig is retried rather than trusted. Throttled, because a model
 * that genuinely has no morph targets would otherwise re-traverse every frame
 * forever.
 */
export class RigBinder {
  private rig: FaceRig | null = null
  private source: Object3D | null = null
  private retryIn = 0
  private readonly retrySeconds: number

  constructor(retrySeconds = 0.25) {
    this.retrySeconds = retrySeconds
  }

  /** Call once per frame. Returns the rig to drive, or null if none is bound. */
  resolve(root: Object3D, deltaSeconds: number): FaceRig | null {
    this.retryIn -= deltaSeconds
    const bound = this.rig
    const needsBind = bound === null || this.source !== root || (bound.isEmpty && this.retryIn <= 0)
    if (needsBind) {
      this.rig = FaceRig.fromObject(root)
      this.source = root
      this.retryIn = this.retrySeconds
    }
    return this.rig !== null && !this.rig.isEmpty ? this.rig : null
  }
}
