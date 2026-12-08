// @vitest-environment node
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ARKIT_BLENDSHAPES, normalizeBlendshapeName } from './arkit'
import { DEFAULT_JUDGE_FACE_ID, JUDGE_FACES, judgeFaceById } from './judgeFaces'

const PUBLIC_DIR = fileURLToPath(new URL('../../../../public', import.meta.url))

/** The JSON chunk of a GLB: the scene description, without the binary buffer. */
function readGlbJson(path: string): {
  meshes?: { extras?: { targetNames?: string[] } }[]
} {
  const bytes = readFileSync(path)
  expect(bytes.readUInt32LE(0)).toBe(0x46546c67) // "glTF"
  const jsonLength = bytes.readUInt32LE(12)
  expect(bytes.readUInt32LE(16)).toBe(0x4e4f534a) // "JSON"
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'))
}

describe('judge faces', () => {
  it('falls back to the default face for an unknown or missing id', () => {
    expect(judgeFaceById(undefined).id).toBe(DEFAULT_JUDGE_FACE_ID)
    expect(judgeFaceById('judge-99').id).toBe(DEFAULT_JUDGE_FACE_ID)
    expect(judgeFaceById('judge-3').id).toBe('judge-3')
  })

  it('has unique ids', () => {
    expect(new Set(JUDGE_FACES.map((face) => face.id)).size).toBe(JUDGE_FACES.length)
  })

  // The asset contract in avatar/README.md, checked against the files that
  // ship. A regenerated model that lost its face units would otherwise render
  // and never move a muscle, which only shows up by eye.
  describe.each(JUDGE_FACES)('$id asset', (face) => {
    const glb = `${PUBLIC_DIR}${face.modelUrl}`

    it('ships a model under 15MB and a thumbnail', () => {
      expect(statSync(glb).size).toBeLessThan(15 * 1024 * 1024)
      expect(statSync(`${PUBLIC_DIR}${face.thumbnailUrl}`).size).toBeGreaterThan(0)
    })

    it('carries all 52 ARKit morph targets', () => {
      const names = new Set(
        (readGlbJson(glb).meshes ?? [])
          .flatMap((mesh) => mesh.extras?.targetNames ?? [])
          .map(normalizeBlendshapeName)
          .filter((name) => name !== null),
      )
      expect([...ARKIT_BLENDSHAPES].filter((name) => !names.has(name))).toEqual([])
    })
  })
})
