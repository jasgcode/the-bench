import { describe, expect, it } from 'vitest'
import {
  MAX_SPEECH_PHRASES,
  MAX_SPEECH_PHRASE_CHARS,
  buildSpeechPhraseList,
  extractCaseNames,
  extractProperNouns,
  parseManualSpeechTerms,
  type SpeechPhraseSource,
} from './speechPhrases'
import type { StructuredBriefAnalysis } from './types'

function structured(patch: Partial<StructuredBriefAnalysis>): StructuredBriefAnalysis {
  return {
    parties: [],
    claims: [],
    citedCases: [],
    argumentBullets: [],
    strengths: [],
    weaknesses: [],
    summary: '',
    ...patch,
  }
}

function source(patch: Partial<SpeechPhraseSource>): SpeechPhraseSource {
  return {
    manualTerms: [],
    title: '',
    briefs: [],
    caseSummary: '',
    legalIssues: [],
    agenda: [],
    ...patch,
  }
}

describe('buildSpeechPhraseList', () => {
  it('puts manual terms first, then parties, caption, and cited cases', () => {
    const phrases = buildSpeechPhraseList(
      source({
        manualTerms: ['res judicata'],
        title: 'Okonkwo v. Delacroix Holdings',
        briefs: [
          {
            structuredBrief: structured({
              parties: ['Adaeze Okonkwo', 'Delacroix Holdings LLC'],
              citedCases: ['Miranda v. Arizona'],
            }),
            extractedText: '',
          },
        ],
      }),
    )

    expect(phrases).toEqual([
      'res judicata',
      'Adaeze Okonkwo',
      'Delacroix Holdings LLC',
      'Okonkwo v. Delacroix Holdings',
      'Okonkwo',
      'Delacroix Holdings',
      'Miranda v. Arizona',
      'Miranda',
      'Arizona',
    ])
  })

  it('dedupes case-insensitively and keeps the first spelling', () => {
    const phrases = buildSpeechPhraseList(
      source({
        manualTerms: ['Chevron Deference', '  chevron   deference ', 'CHEVRON DEFERENCE'],
        briefs: [
          {
            structuredBrief: structured({ parties: ['Acme Corp', 'acme corp'] }),
            extractedText: 'Acme Corp argues Chevron Deference applies.',
          },
          { structuredBrief: structured({ parties: ['ACME CORP'] }), extractedText: '' },
        ],
      }),
    )

    expect(phrases).toEqual(['Chevron Deference', 'Acme Corp'])
  })

  it('caps the list and drops overlong or trivial phrases', () => {
    const many = Array.from({ length: MAX_SPEECH_PHRASES + 50 }, (_, i) => `Party Number ${i}`)
    const phrases = buildSpeechPhraseList(
      source({
        manualTerms: ['x', 'A'.repeat(MAX_SPEECH_PHRASE_CHARS + 1)],
        briefs: [{ structuredBrief: structured({ parties: many }), extractedText: '' }],
      }),
    )

    expect(phrases).toHaveLength(MAX_SPEECH_PHRASES)
    expect(phrases[0]).toBe('Party Number 0')
    expect(phrases.every((p) => p.length >= 3 && p.length <= MAX_SPEECH_PHRASE_CHARS)).toBe(true)
  })

  it('tolerates a missing brief and an unanalysed one', () => {
    const phrases = buildSpeechPhraseList(
      source({
        briefs: [null, { structuredBrief: null, extractedText: 'See Terry v. Ohio, 392 U.S. 1.' }],
      }),
    )

    expect(phrases).toContain('Terry v. Ohio')
  })
})

describe('extractCaseNames', () => {
  it('finds captions and drops a leading citation signal', () => {
    expect(
      extractCaseNames('See Brown v. Board of Education, 347 U.S. 483; cf. Plessy v. Ferguson.'),
    ).toEqual(['Brown v. Board of Education', 'Plessy v. Ferguson'])
  })
})

describe('extractProperNouns', () => {
  it('keeps multi-word names and strips sentence openers', () => {
    expect(
      extractProperNouns('The Federal Trade Commission sued. In Ninth Circuit practice, yes.'),
    ).toEqual(['Federal Trade Commission', 'Ninth Circuit'])
  })
})

describe('parseManualSpeechTerms', () => {
  it('splits on newlines, commas, and semicolons', () => {
    expect(parseManualSpeechTerms('certiorari\n  mens rea, Daubert ;\n\n')).toEqual([
      'certiorari',
      'mens rea',
      'Daubert',
    ])
  })
})
