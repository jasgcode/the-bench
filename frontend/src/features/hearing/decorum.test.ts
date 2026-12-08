import { describe, expect, it } from 'vitest'

import { decorumNeedsWork, parseDecorumReport } from './decorum'

const FRAME = {
  rubric_version: 1,
  counsel_turns: 3,
  questions_answered: 1,
  honorific_uses: 2,
  items: [
    {
      id: 'opening',
      title: 'Opening address',
      guidance: 'Begin with "May it please the court."',
      status: 'met',
      count: 0,
      detail: '',
      notes: [],
    },
    {
      id: 'direct_answer',
      title: 'Answering the question asked',
      guidance: 'Answer first, then explain.',
      status: 'needs_work',
      count: 1,
      detail: '0 of 1 answered directly',
      notes: ['Lead with yes or no.'],
    },
  ],
}

describe('parseDecorumReport', () => {
  it('reads a decorum_update frame', () => {
    const report = parseDecorumReport(FRAME)
    expect(report?.counselTurns).toBe(3)
    expect(report?.honorificUses).toBe(2)
    expect(report?.items.map((item) => item.status)).toEqual(['met', 'needs_work'])
    expect(decorumNeedsWork(report!).map((item) => item.id)).toEqual(['direct_answer'])
  })

  it('reads its own saved shape back unchanged', () => {
    const report = parseDecorumReport(FRAME)
    expect(parseDecorumReport(report)).toEqual(report)
  })

  it('drops malformed items and rejects reports with none left', () => {
    const report = parseDecorumReport({
      items: [
        { id: 'x', title: 'X', status: 'excellent' },
        { title: 'No id', status: 'met' },
        FRAME.items[0],
      ],
    })
    expect(report?.items.map((item) => item.id)).toEqual(['opening'])
    expect(parseDecorumReport({ items: [{ id: 'x' }] })).toBeUndefined()
    expect(parseDecorumReport(null)).toBeUndefined()
    expect(parseDecorumReport({ items: 'nope' })).toBeUndefined()
  })

  it('bounds notes, text, and counts from the wire', () => {
    const report = parseDecorumReport({
      counsel_turns: -4,
      items: [
        {
          id: 'address',
          title: 'Addressing the bench',
          guidance: 'g'.repeat(5_000),
          status: 'needs_work',
          count: Number.NaN,
          notes: ['a', 'b', 'c', 'd', 'e', 7],
        },
      ],
    })
    const item = report!.items[0]!
    expect(report!.counselTurns).toBe(0)
    expect(item.count).toBe(0)
    expect(item.guidance.length).toBeLessThanOrEqual(600)
    expect(item.notes).toEqual(['a', 'b', 'c'])
  })
})
