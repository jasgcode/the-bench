import { describe, expect, it } from 'vitest'
import type { BlendshapeWeights } from './arkit'
import { blendWeights, dampWeights, layerWeights, resolveExpressionWeights } from './expression'

describe('expression weights', () => {
  it('scales a pose by intensity', () => {
    const full = resolveExpressionWeights('stern', 1)
    const half = resolveExpressionWeights('stern', 0.5)

    expect(full.browDownLeft).toBeCloseTo(0.38)
    expect(half.browDownLeft).toBeCloseTo(0.19)
  })

  it('keeps every weight inside the rig range', () => {
    const over = resolveExpressionWeights('approving', 99)
    for (const weight of Object.values(over)) {
      expect(weight).toBeGreaterThanOrEqual(0)
      expect(weight).toBeLessThanOrEqual(1)
    }
  })

  it('crossfades between poses', () => {
    const mid = blendWeights({ jawOpen: 0 }, { jawOpen: 0.8 }, 0.5)
    expect(mid.jawOpen).toBeCloseTo(0.4)
  })

  it('layers speech over an expression without stacking past the rig intent', () => {
    // Both want the jaw. The louder one wins rather than the two summing into
    // a dislocated jaw.
    const layered = layerWeights({ jawOpen: 0.5, browDownLeft: 0.3 }, { jawOpen: 0.2 })
    expect(layered.jawOpen).toBeCloseTo(0.5)
    expect(layered.browDownLeft).toBeCloseTo(0.3)
  })

  it('damps toward the target at a rate independent of frame rate', () => {
    const target = { jawOpen: 1 }
    let coarse: BlendshapeWeights = { jawOpen: 0 }
    coarse = dampWeights(coarse, target, 10, 1 / 30)
    coarse = dampWeights(coarse, target, 10, 1 / 30)

    let fine: BlendshapeWeights = { jawOpen: 0 }
    for (let i = 0; i < 4; i += 1) fine = dampWeights(fine, target, 10, 1 / 60)

    expect(fine.jawOpen).toBeCloseTo(coarse.jawOpen ?? 0, 5)
  })

  it('settles exactly at rest instead of trailing a residue', () => {
    let weights: BlendshapeWeights = { jawOpen: 0.4 }
    for (let i = 0; i < 200; i += 1) weights = dampWeights(weights, {}, 14, 1 / 60)
    expect(weights.jawOpen).toBe(0)
  })
})
