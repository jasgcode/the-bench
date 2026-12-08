import { describe, expect, it } from 'vitest'

import { describeLiveLoopClose } from './useHearingLiveLoop'

describe('describeLiveLoopClose', () => {
  it('maps the server diagnostic codes to the remedy', () => {
    expect(describeLiveLoopClose(4001, 'Authentication failed')).toBe(
      'The live hearing could not be authorized. Start the hearing again.',
    )
    expect(describeLiveLoopClose(4003, 'Connection not allowed')).toBe(
      'The live hearing connection was refused. Reload the page and start again.',
    )
    expect(describeLiveLoopClose(4008, 'An active hearing already exists')).toBe(
      'Another connection still holds this hearing. Wait a few seconds, then start again.',
    )
    expect(describeLiveLoopClose(4009, 'Beta usage limit reached')).toBe(
      'Alpha usage limit reached. The hearing cannot start until the window resets.',
    )
  })

  it('falls back to the server reason for unmapped codes', () => {
    expect(describeLiveLoopClose(1013, 'Try again later')).toBe('Try again later')
  })

  it('has a last resort for a codeless close', () => {
    expect(describeLiveLoopClose(1006, '')).toBe('Disconnected from the bench')
  })
})
