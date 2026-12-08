import { describe, expect, it } from 'vitest'
import { evaluationFrame } from './data/evaluationFixture'
import { parseEvaluationState, parseHearingEvaluation } from './evaluation'

describe('parseHearingEvaluation', () => {
  it('reads the snake_case frame into the client shape', () => {
    const evaluation = parseHearingEvaluation(evaluationFrame)

    expect(evaluation?.court).toEqual({
      id: 'us_supreme_court',
      name: 'Supreme Court of the United States',
      draft: true,
      origin: 'default',
    })
    expect(evaluation?.overall).toMatchObject({ average: 2, rating: 'Developing', invalidRows: 1 })
    expect(evaluation?.sections[0]?.rows[0]).toMatchObject({
      id: '4.1',
      score: 1,
      redFlag: true,
    })
    expect(evaluation?.feedback.priorities[0]?.betterAnswer).toContain('De novo')
    expect(evaluation?.feedback.decorumFixes[0]?.row).toBe('6.2')
    expect(evaluation?.delivery?.paceWpm).toBe(186)
  })

  it("remembers when Section 6 used the student's own court guide", () => {
    const custom = { ...evaluationFrame, court: { ...evaluationFrame.court, origin: 'custom' } }
    const forged = { ...evaluationFrame, court: { ...evaluationFrame.court, origin: 'admin' } }

    expect(parseHearingEvaluation(custom)?.court.origin).toBe('custom')
    expect(parseHearingEvaluation(forged)?.court.origin).toBe('default')
  })

  it('reads its own saved snapshot back unchanged', () => {
    const once = parseHearingEvaluation(evaluationFrame)
    const twice = parseHearingEvaluation(JSON.parse(JSON.stringify(once)))

    expect(twice).toEqual(once)
  })

  it('does not trust a scored row without a score', () => {
    const tampered = structuredClone(evaluationFrame)
    const row = tampered.sections[0]!.rows[0]! as Record<string, unknown>
    row.score = 7

    const parsed = parseHearingEvaluation(tampered)

    expect(parsed?.sections[0]?.rows[0]).toMatchObject({ status: 'invalid', score: null })
  })

  it('bounds quotes, lists, and drafts', () => {
    const huge = structuredClone(evaluationFrame) as Record<string, unknown> & {
      court: Record<string, unknown>
      feedback: { strengths: unknown[] }
    }
    huge.court.draft = 'no'
    huge.feedback.strengths = Array.from({ length: 9 }, () => ({
      turn: 'T1',
      at: '0:01',
      speaker: 'counsel',
      quote: 'x'.repeat(5_000),
      why: 'y',
    }))

    const parsed = parseHearingEvaluation(huge)

    expect(parsed?.court.draft).toBe(true)
    expect(parsed?.feedback.strengths).toHaveLength(2)
    expect(parsed?.feedback.strengths[0]?.quote.length).toBe(500)
  })

  it('returns undefined for anything without sections', () => {
    expect(parseHearingEvaluation(undefined)).toBeUndefined()
    expect(parseHearingEvaluation({ sections: [] })).toBeUndefined()
    expect(parseHearingEvaluation('nope')).toBeUndefined()
  })
})

describe('parseEvaluationState', () => {
  it('reads each frame status', () => {
    expect(parseEvaluationState({ status: 'running' })).toEqual({ kind: 'running' })
    expect(parseEvaluationState({ status: 'insufficient', message: 'Too short.' })).toEqual({
      kind: 'insufficient',
      message: 'Too short.',
    })
    expect(parseEvaluationState({ status: 'error' })?.kind).toBe('error')
    expect(parseEvaluationState({ status: 'mystery' })).toBeUndefined()
  })
})
