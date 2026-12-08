import { describe, expect, it } from 'vitest'
import { lowTimeThresholdSeconds, stageCue, type StageCueInput } from './stageCue'

const base: StageCueInput = {
  liveStatus: 'recording',
  preparing: false,
  benchSpeaking: false,
  deliberating: false,
  remainingSeconds: 600,
  totalSeconds: 900,
}

describe('stageCue', () => {
  it('gives counsel the floor while recording with time in hand', () => {
    expect(stageCue(base)).toEqual({ tone: 'floor', label: 'You have the floor', time: '10:00' })
  })

  it('shows the bench asking over every clock state', () => {
    expect(stageCue({ ...base, benchSpeaking: true, remainingSeconds: 0 }).tone).toBe('bench')
  })

  it('turns amber inside the low-time window and red at zero', () => {
    expect(stageCue({ ...base, remainingSeconds: 120 }).tone).toBe('low')
    expect(stageCue({ ...base, remainingSeconds: 0 })).toMatchObject({
      tone: 'expired',
      time: '0:00',
    })
  })

  it('shows conferring while the panel deliberates', () => {
    expect(stageCue({ ...base, deliberating: true }).tone).toBe('conferring')
  })

  it('never claims the bench is listening on a dead socket', () => {
    expect(stageCue({ ...base, liveStatus: 'error', benchSpeaking: true }).tone).toBe('offline')
  })

  it('says the bench is being prepared before the socket exists', () => {
    expect(stageCue({ ...base, liveStatus: 'disconnected', preparing: true }).label).toBe(
      'Preparing the bench',
    )
    expect(stageCue({ ...base, liveStatus: 'disconnected' }).label).toBe('Live session offline')
  })

  it('distinguishes not started from paused', () => {
    expect(stageCue({ ...base, liveStatus: 'ready', remainingSeconds: null })).toEqual({
      tone: 'idle',
      label: 'Ready when you are',
      time: null,
    })
    expect(stageCue({ ...base, liveStatus: 'ready' }).label).toBe('Paused')
  })
})

describe('lowTimeThresholdSeconds', () => {
  it('is a fifth of the argument, clamped to one to five minutes', () => {
    expect(lowTimeThresholdSeconds(300)).toBe(60)
    expect(lowTimeThresholdSeconds(900)).toBe(180)
    expect(lowTimeThresholdSeconds(3600)).toBe(300)
  })
})
