import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  detectWebgl,
  deviceCapabilities,
  resetDeviceCapabilities,
  shouldRenderAvatar,
} from './capabilities'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  resetDeviceCapabilities()
})

describe('avatar capabilities', () => {
  it('reports no WebGL when the context cannot be created', () => {
    // jsdom has no GPU, so this is the honest default in tests.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(detectWebgl()).toBe(false)
  })

  it('treats a thrown getContext as no WebGL rather than crashing the hearing', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('context lost')
    })
    expect(detectWebgl()).toBe(false)
  })

  it('probes the device once, not on every read', () => {
    // detectWebgl allocates a canvas. Re-probing per render would leave one
    // behind every frame.
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

    deviceCapabilities()
    deviceCapabilities()
    deviceCapabilities()

    expect(getContext).toHaveBeenCalledTimes(1)
  })

  it('holds back the canvas on low-power devices even when WebGL exists', () => {
    expect(shouldRenderAvatar({ webgl: true, lowPower: true })).toBe(false)
    expect(shouldRenderAvatar({ webgl: true, lowPower: false })).toBe(true)
    expect(shouldRenderAvatar({ webgl: false, lowPower: false })).toBe(false)
  })
})
