import { describe, expect, it } from 'vitest'
import { captionAt, captionCues, readingSeconds } from './captions'

describe('captionCues', () => {
  it('breaks on sentence ends', () => {
    expect(captionCues('Counsel, what is your rule? And where is it from.')).toEqual([
      'Counsel, what is your rule?',
      'And where is it from.',
    ])
  })

  it('keeps every cue under the limit without dropping words', () => {
    const text =
      'Suppose the agency had issued the guidance after notice and comment, would your argument about the procedural defect still hold, or does it collapse entirely'
    const cues = captionCues(text, 40)
    for (const cue of cues) expect(cue.length).toBeLessThanOrEqual(40)
    expect(cues.join(' ')).toBe(text)
  })

  it('does not break a case name at "v."', () => {
    expect(captionCues('The matter of Carson v. Harbor City. Proceed.')).toEqual([
      'The matter of Carson v. Harbor City.',
      'Proceed.',
    ])
  })

  it('shows markdown emphasis as plain words', () => {
    expect(captionCues('In *Carson v. Harbor City*, the __court__ held so.')).toEqual([
      'In Carson v. Harbor City, the court held so.',
    ])
  })

  it('returns nothing for blank text', () => {
    expect(captionCues('   ')).toEqual([])
  })
})

describe('captionAt', () => {
  const cues = ['aaaa', 'bbbbbbbbbbbb']

  it('advances by character share of the clip', () => {
    expect(captionAt(cues, 0)).toBe('aaaa')
    expect(captionAt(cues, 0.2)).toBe('aaaa')
    expect(captionAt(cues, 0.3)).toBe('bbbbbbbbbbbb')
  })

  it('holds the last cue at and past the end', () => {
    expect(captionAt(cues, 1)).toBe('bbbbbbbbbbbb')
    expect(captionAt(cues, 4)).toBe('bbbbbbbbbbbb')
  })
})

describe('readingSeconds', () => {
  it('scales with words inside sane bounds', () => {
    expect(readingSeconds('Yes?')).toBe(2)
    expect(readingSeconds(Array(400).fill('word').join(' '))).toBe(14)
    expect(readingSeconds(Array(20).fill('word').join(' '))).toBeCloseTo(20 / 2.65 + 0.5)
  })
})
