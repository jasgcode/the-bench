import { describe, expect, it } from 'vitest'
import { sessionLengthToSeconds } from './sessionLength'

describe('sessionLengthToSeconds', () => {
  it('times the lengths a new hearing can choose', () => {
    expect(sessionLengthToSeconds('5min')).toBe(300)
    expect(sessionLengthToSeconds('10min')).toBe(600)
    expect(sessionLengthToSeconds('15min')).toBe(900)
  })

  it('keeps the clock of a hearing saved at a length setup no longer offers', () => {
    // Setup offered 1, 20 and 30 minutes until 2026-11-03; those hearings reopen.
    expect(sessionLengthToSeconds('1min')).toBe(60)
    expect(sessionLengthToSeconds('30min')).toBe(1800)
  })

  it('falls back to fifteen minutes for a length it cannot read', () => {
    expect(sessionLengthToSeconds('')).toBe(900)
  })
})
