import { describe, expect, it } from 'vitest'
import { moodFromBench, type BenchSignals } from './judgeMood'

const quiet: BenchSignals = {
  speaking: false,
  counselSpeaking: false,
  deliberating: false,
  responsiveness: null,
  degraded: false,
}

describe('moodFromBench', () => {
  it('rests when nothing is happening', () => {
    expect(moodFromBench(quiet).expression).toBe('neutral')
  })

  it('reads a weak answer as skepticism while the bench questions', () => {
    expect(moodFromBench({ ...quiet, speaking: true, responsiveness: 2.5 }).expression).toBe(
      'skeptical',
    )
  })

  it('stays attentive when questioning after a solid answer', () => {
    expect(moodFromBench({ ...quiet, speaking: true, responsiveness: 8 }).expression).toBe(
      'attentive',
    )
  })

  it('prefers the bench speaking over any other signal', () => {
    const busy = { ...quiet, speaking: true, counselSpeaking: true, deliberating: true }
    expect(moodFromBench(busy).expression).toBe('attentive')
  })

  it('approves of a strong answer while counsel holds the floor', () => {
    expect(moodFromBench({ ...quiet, counselSpeaking: true, responsiveness: 9 }).expression).toBe(
      'approving',
    )
  })

  it('falls flat when the hearing is degraded, whatever else is set', () => {
    const broken = { ...quiet, degraded: true, speaking: true, responsiveness: 1 }
    expect(moodFromBench(broken).expression).toBe('neutral')
  })
})
