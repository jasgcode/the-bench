import { Mesh, Object3D } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { buildPlaceholderHeadGeometry } from './placeholderGeometry'
import { FaceRig, RigBinder } from './rig'

function meshWithShapes(names: string[]): Mesh {
  const mesh = new Mesh()
  mesh.morphTargetDictionary = Object.fromEntries(names.map((name, index) => [name, index]))
  mesh.morphTargetInfluences = names.map(() => 0)
  return mesh
}

describe('FaceRig', () => {
  it('binds ARKit names across every mesh that carries them', () => {
    const root = new Object3D()
    // A real head splits the same shape across face, teeth, and lashes.
    const face = meshWithShapes(['jawOpen', 'eyeBlinkLeft'])
    const teeth = meshWithShapes(['jawOpen'])
    root.add(face, teeth)

    const rig = FaceRig.fromObject(root)
    rig.apply({ jawOpen: 0.7 })

    expect(face.morphTargetInfluences?.[0]).toBeCloseTo(0.7)
    expect(teeth.morphTargetInfluences?.[0]).toBeCloseTo(0.7)
  })

  it('accepts the naming variants exporters emit', () => {
    const root = new Object3D()
    const mesh = meshWithShapes(['Head.jawOpen', 'MouthSmileLeft', 'brow_inner_up'])
    root.add(mesh)

    expect([...FaceRig.fromObject(root).available].sort()).toEqual([
      'browInnerUp',
      'jawOpen',
      'mouthSmileLeft',
    ])
  })

  it('releases shapes that stop being requested', () => {
    const root = new Object3D()
    const mesh = meshWithShapes(['jawOpen'])
    root.add(mesh)
    const rig = FaceRig.fromObject(root)

    rig.apply({ jawOpen: 1 })
    rig.apply({})

    expect(mesh.morphTargetInfluences?.[0]).toBe(0)
  })

  it('reports an empty rig for a model with no morph targets', () => {
    expect(FaceRig.fromObject(new Object3D()).isEmpty).toBe(true)
  })

  it('drives the placeholder head that ships with the feature', () => {
    const geometry = buildPlaceholderHeadGeometry()
    const mesh = new Mesh(geometry)
    mesh.updateMorphTargets()
    const root = new Object3D().add(mesh)

    const rig = FaceRig.fromObject(root)
    expect(rig.available.has('jawOpen')).toBe(true)
    expect(rig.available.has('eyeBlinkLeft')).toBe(true)

    rig.apply({ jawOpen: 0.5 })
    const index = mesh.morphTargetDictionary?.jawOpen ?? -1
    expect(mesh.morphTargetInfluences?.[index]).toBeCloseTo(0.5)
  })

  it('gives the placeholder head one full position target per shape', () => {
    const geometry = buildPlaceholderHeadGeometry()
    const base = geometry.attributes.position
    const targets = geometry.morphAttributes.position ?? []
    expect(targets.length).toBeGreaterThan(0)
    for (const target of targets) {
      expect(target.count).toBe(base?.count)
      expect(target.name).not.toBe('')
    }
  })
})

describe('RigBinder', () => {
  it('binds once the face finally mounts, not just on the first frame', () => {
    // The exact shape of the bug this exists for: on frame one the group holds
    // no morph targets, because the head is still resolving.
    const root = new Object3D()
    const binder = new RigBinder(0.25)

    expect(binder.resolve(root, 1 / 60)).toBeNull()

    root.add(meshWithShapes(['jawOpen']))
    // Throttled, so the very next frame still sees nothing...
    expect(binder.resolve(root, 1 / 60)).toBeNull()
    // ...and the retry after the interval picks it up.
    expect(binder.resolve(root, 0.3)).not.toBeNull()
  })

  it('stops traversing once a rig is bound', () => {
    const root = new Object3D()
    root.add(meshWithShapes(['jawOpen']))
    const binder = new RigBinder(0.25)
    const first = binder.resolve(root, 1 / 60)

    const traverse = vi.spyOn(root, 'traverse')
    for (let i = 0; i < 60; i += 1) binder.resolve(root, 1 / 60)

    expect(traverse).not.toHaveBeenCalled()
    expect(binder.resolve(root, 1 / 60)).toBe(first)
  })

  it('rebinds when the model is swapped out', () => {
    const binder = new RigBinder(0.25)
    const first = new Object3D().add(meshWithShapes(['jawOpen']))
    const second = new Object3D().add(meshWithShapes(['jawOpen']))

    const a = binder.resolve(first, 1 / 60)
    const b = binder.resolve(second, 1 / 60)

    expect(a).not.toBe(b)
    expect(b).not.toBeNull()
  })
})
