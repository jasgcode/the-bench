import { describe, expect, it, vi } from 'vitest'
import { sameOriginFetch } from './networkGuard'

describe('sameOriginFetch', () => {
  const origin = 'https://bench.example'

  it('passes same-origin requests through, including relative paths', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    const guarded = sameOriginFetch(inner, origin)
    await guarded('/models/presentation-coach/face_landmarker.task')
    await guarded(`${origin}/mediapipe/x.wasm`)
    expect(inner).toHaveBeenCalledTimes(2)
  })

  it('refuses any other origin without touching the network', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    const guarded = sameOriginFetch(inner, origin)
    await expect(
      guarded('https://odml.pa.googleapis.com/v1/log', { method: 'POST' }),
    ).rejects.toThrow(/Blocked cross-origin/)
    await expect(guarded(new Request('https://cdn.example/x.js'))).rejects.toThrow()
    expect(inner).not.toHaveBeenCalled()
  })
})
