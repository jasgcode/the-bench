import { afterEach, describe, expect, it } from 'vitest'
import {
  markAuthUnavailable,
  resetAuthPhaseForTests,
  setAccessToken,
  waitForAccessToken,
} from './auth-token'

afterEach(() => resetAuthPhaseForTests())

describe('waitForAccessToken', () => {
  it('resolves immediately when a token is already set', async () => {
    setAccessToken('tok-1')
    await expect(waitForAccessToken(50)).resolves.toBe('tok-1')
  })

  it('resolves once a token is set after the wait begins', async () => {
    const pending = waitForAccessToken(1000)
    setAccessToken('tok-2')
    await expect(pending).resolves.toBe('tok-2')
  })

  it('resolves null after the timeout when no token arrives', async () => {
    await expect(waitForAccessToken(10)).resolves.toBeNull()
  })

  it('resolves null without waiting once the handshake settles anonymous', async () => {
    markAuthUnavailable()

    // A long timeout that must not be reached: a signed-out visitor loading the
    // landing page would otherwise stall every public request behind it.
    const started = Date.now()
    await expect(waitForAccessToken(30_000)).resolves.toBeNull()
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('releases callers already waiting when the handshake settles anonymous', async () => {
    const pending = waitForAccessToken(30_000)
    markAuthUnavailable()
    await expect(pending).resolves.toBeNull()
  })

  it('returns the new token after a signed-out session later signs in', async () => {
    markAuthUnavailable()
    await expect(waitForAccessToken(30_000)).resolves.toBeNull()

    setAccessToken('tok-3')
    await expect(waitForAccessToken(50)).resolves.toBe('tok-3')
  })
})
