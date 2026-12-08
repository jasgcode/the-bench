/**
 * Whether this browser should get a 3D avatar at all.
 *
 * The hearing is the product; the avatar is enrichment. Anything uncertain
 * here resolves to "no" and the caller shows a flat fallback, because a
 * half-working WebGL context next to a live transcript is worse than none.
 */

export function detectWebgl(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    // webgl2 only: three's renderer requires it, and a device without it is
    // exactly the device that should get the fallback.
    return canvas.getContext('webgl2') !== null
  } catch {
    return false
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** True when the device looks too small to spend a GPU budget on a face. */
function detectLowPower(): boolean {
  if (typeof navigator === 'undefined') return false
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  if (typeof memory === 'number' && memory > 0 && memory < 4) return true
  return typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2
}

/** Fixed for the life of the tab: the GPU and the core count do not change. */
export interface DeviceCapabilities {
  webgl: boolean
  lowPower: boolean
}

let cached: DeviceCapabilities | null = null

/**
 * Probed once per tab. `detectWebgl` allocates a canvas, so calling this on
 * every render would leave one behind every frame the avatar re-renders.
 */
export function deviceCapabilities(): DeviceCapabilities {
  cached ??= { webgl: detectWebgl(), lowPower: detectLowPower() }
  return cached
}

/** Test seam: drops the cached probe so a test can vary the environment. */
export function resetDeviceCapabilities(): void {
  cached = null
}

export function shouldRenderAvatar(capabilities: DeviceCapabilities): boolean {
  return capabilities.webgl && !capabilities.lowPower
}
