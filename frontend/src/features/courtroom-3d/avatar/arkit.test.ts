import { describe, expect, it } from 'vitest'
import { blendshapeEntries, blendshapeNames, clampWeight, normalizeBlendshapeName } from './arkit'

describe('blendshape names', () => {
  it('accepts the variants exporters emit for the same shape', () => {
    expect(normalizeBlendshapeName('jawOpen')).toBe('jawOpen')
    expect(normalizeBlendshapeName('Head.jawOpen')).toBe('jawOpen')
    expect(normalizeBlendshapeName('JawOpen')).toBe('jawOpen')
    expect(normalizeBlendshapeName('jaw_open')).toBe('jawOpen')
    expect(normalizeBlendshapeName('brow-inner-up')).toBe('browInnerUp')
  })

  it('rejects names outside the vocabulary rather than guessing', () => {
    // Viseme tracks and corrective shapes ride along in real models. Driving
    // them by accident would move parts of the face nothing asked for.
    expect(normalizeBlendshapeName('viseme_aa')).toBeNull()
    expect(normalizeBlendshapeName('CTRL_expressions_browRaiseIn')).toBeNull()
    expect(normalizeBlendshapeName('')).toBeNull()
  })
})

describe('weight map helpers', () => {
  it('drops keys outside the vocabulary instead of trusting them', () => {
    // This is what the guard buys over a cast: a typo in a pose literal is
    // dropped here rather than reaching the rig as a name nothing binds.
    const entries = blendshapeEntries({ jawOpen: 0.4, jawOpn: 0.9 } as never)
    expect(entries).toEqual([['jawOpen', 0.4]])
  })

  it('lists every shape any map names, once', () => {
    expect(blendshapeNames({ jawOpen: 0.2 }, { jawOpen: 0.5, browInnerUp: 0.1 }).sort()).toEqual([
      'browInnerUp',
      'jawOpen',
    ])
  })
})

describe('clampWeight', () => {
  it('holds weights inside the range a morph target accepts', () => {
    expect(clampWeight(-1)).toBe(0)
    expect(clampWeight(2)).toBe(1)
    expect(clampWeight(Number.NaN)).toBe(0)
  })
})
