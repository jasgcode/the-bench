/**
 * ARKit blendshape vocabulary.
 *
 * Every realistic-avatar pipeline worth using speaks this: Apple ARKit, Ready
 * Player Me, Character Creator, MetaHuman exports, and Rokoko/Faceware capture
 * all emit these 52 names. Binding to the vocabulary rather than to one
 * vendor's rig means a better model can be dropped in later without touching
 * the expression code.
 */

export const ARKIT_BLENDSHAPES = [
  'browDownLeft',
  'browDownRight',
  'browInnerUp',
  'browOuterUpLeft',
  'browOuterUpRight',
  'cheekPuff',
  'cheekSquintLeft',
  'cheekSquintRight',
  'eyeBlinkLeft',
  'eyeBlinkRight',
  'eyeLookDownLeft',
  'eyeLookDownRight',
  'eyeLookInLeft',
  'eyeLookInRight',
  'eyeLookOutLeft',
  'eyeLookOutRight',
  'eyeLookUpLeft',
  'eyeLookUpRight',
  'eyeSquintLeft',
  'eyeSquintRight',
  'eyeWideLeft',
  'eyeWideRight',
  'jawForward',
  'jawLeft',
  'jawOpen',
  'jawRight',
  'mouthClose',
  'mouthDimpleLeft',
  'mouthDimpleRight',
  'mouthFrownLeft',
  'mouthFrownRight',
  'mouthFunnel',
  'mouthLeft',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthPucker',
  'mouthRight',
  'mouthRollLower',
  'mouthRollUpper',
  'mouthShrugLower',
  'mouthShrugUpper',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
  'noseSneerLeft',
  'noseSneerRight',
  'tongueOut',
] as const

export type ArkitBlendshape = (typeof ARKIT_BLENDSHAPES)[number]

/** A sparse set of blendshape weights in 0..1. Absent keys mean "at rest". */
export type BlendshapeWeights = Partial<Record<ArkitBlendshape, number>>

const ARKIT_LOOKUP = new Set<string>(ARKIT_BLENDSHAPES)

export function isArkitBlendshape(name: string): name is ArkitBlendshape {
  return ARKIT_LOOKUP.has(name)
}

/**
 * Normalize the naming variants exporters produce for the same shape.
 *
 * MakeHuman's face units use plain ARKit names, Blender's glTF exporter prefixes the
 * shape-key group, and older Character Creator rigs use PascalCase. Matching
 * loosely here is what lets an arbitrary GLB bind without a per-asset mapping
 * table. A name outside the vocabulary returns null. Viseme tracks and
 * corrective shapes land there and are left undriven.
 */
export function normalizeBlendshapeName(raw: string): ArkitBlendshape | null {
  const bare = raw.includes('.') ? (raw.split('.').pop() ?? raw) : raw
  if (isArkitBlendshape(bare)) return bare

  const camel = bare.charAt(0).toLowerCase() + bare.slice(1)
  if (isArkitBlendshape(camel)) return camel

  const collapsed = bare.replace(/[\s_-]/g, '').toLowerCase()
  for (const candidate of ARKIT_BLENDSHAPES) {
    if (candidate.toLowerCase() === collapsed) return candidate
  }
  return null
}

export function clampWeight(value: number): number {
  if (Number.isNaN(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/**
 * Entries of a weight map, narrowed with `isArkitBlendshape` rather than cast.
 *
 * `Object.entries` gives back `string`, and asserting that back to the key
 * union is the kind of cast that silently survives a typo in a pose literal.
 * Filtering through the guard costs one comparison per shape and cannot lie.
 */
export function blendshapeEntries(weights: BlendshapeWeights): [ArkitBlendshape, number][] {
  const entries: [ArkitBlendshape, number][] = []
  for (const [name, weight] of Object.entries(weights)) {
    if (isArkitBlendshape(name) && weight !== undefined) entries.push([name, weight])
  }
  return entries
}

/** Every shape named by any of *maps*, once each. */
export function blendshapeNames(...maps: BlendshapeWeights[]): ArkitBlendshape[] {
  const names = new Set<ArkitBlendshape>()
  for (const map of maps) {
    for (const name of Object.keys(map)) {
      if (isArkitBlendshape(name)) names.add(name)
    }
  }
  return [...names]
}
