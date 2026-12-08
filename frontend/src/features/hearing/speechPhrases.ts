// Phrase-list hints for Azure Speech. The recognizer is good at ordinary
// English and bad at the words a hearing turns on: party names, case names,
// Latin. A phrase list biases it toward those without a custom model.

import type { AgendaItem, StructuredBriefAnalysis } from './types'

/**
 * Azure accepts up to 500 phrases, but recognition of ordinary speech degrades
 * as the list grows, so stay well under it.
 */
export const MAX_SPEECH_PHRASES = 200
/** Longer than any real case caption; anything past this is a sentence, not a term. */
export const MAX_SPEECH_PHRASE_CHARS = 100
/** Counsel's own additions, kept separate so a long brief cannot crowd them out. */
export const MAX_MANUAL_SPEECH_TERMS = 50

export interface SpeechPhraseSource {
  /** Typed by counsel in setup. Always first, so the cap never drops them. */
  manualTerms: string[]
  title: string
  briefs: Array<{
    structuredBrief: StructuredBriefAnalysis | null
    extractedText: string
  } | null>
  caseSummary: string
  legalIssues: string[]
  agenda: AgendaItem[]
}

// "Miranda v. Arizona", "Brown v. Board of Education". Each side is a run of
// capitalised words, allowing the small connectors captions use.
const CASE_NAME =
  /\b([A-Z][\w.'&-]*(?:\s+(?:of|the|and|for|ex rel\.|[A-Z][\w.'&-]*))*)\s+v(?:s)?\.\s+([A-Z][\w.'&-]*(?:\s+(?:of|the|and|for|[A-Z][\w.'&-]*))*)/g
// Two or more capitalised words in a row: names, agencies, statutes.
const PROPER_NOUN_RUN = /\b[A-Z][a-z][\w'-]*(?:\s+(?:of\s+)?[A-Z][a-z][\w'-]*)+/g
// Capitalised openers that make a run look like a name when it is not.
// Also citation signals ("See Miranda v. Arizona").
const RUN_STOPWORDS = new Set([
  'The',
  'This',
  'That',
  'In',
  'On',
  'At',
  'But',
  'And',
  'If',
  'When',
  'As',
  'Under',
  'See',
  'Cf.',
])

/**
 * The phrase list for one hearing: deduplicated case-insensitively, ordered by
 * how sure we are the phrase matters, and capped.
 */
export function buildSpeechPhraseList(source: SpeechPhraseSource): string[] {
  const structured = source.briefs
    .map((brief) => brief?.structuredBrief)
    .filter((brief): brief is StructuredBriefAnalysis => Boolean(brief))
  const briefText = source.briefs.map((brief) => brief?.extractedText ?? '').join('\n')
  const contextText = [source.caseSummary, ...source.legalIssues, ...agendaText(source.agenda)]

  const ordered = [
    ...source.manualTerms.slice(0, MAX_MANUAL_SPEECH_TERMS),
    ...structured.flatMap((brief) => brief.parties),
    ...caseNameVariants(source.title),
    ...structured.flatMap((brief) => brief.citedCases.flatMap(caseNameVariants)),
    ...extractCaseNames(briefText).flatMap(caseNameVariants),
    ...contextText.flatMap(extractProperNouns),
    ...extractProperNouns(briefText),
  ]

  const seen = new Set<string>()
  const phrases: string[] = []
  for (const raw of ordered) {
    const phrase = normalizePhrase(raw)
    if (!phrase) continue
    const key = phrase.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    phrases.push(phrase)
    if (phrases.length >= MAX_SPEECH_PHRASES) break
  }
  return phrases
}

/** Split the setup textarea: one term per line or comma. */
export function parseManualSpeechTerms(value: string): string[] {
  return value
    .split(/[\n,;]/)
    .map((term) => term.trim())
    .filter(Boolean)
    .slice(0, MAX_MANUAL_SPEECH_TERMS)
}

/** "Smith v. Jones" → the full caption plus each side, since counsel says both. */
export function caseNameVariants(caption: string): string[] {
  const sides = caption.split(/\s+v(?:s)?\.?\s+/)
  if (sides.length !== 2) return [caption]
  return [caption, ...sides]
}

export function extractCaseNames(text: string): string[] {
  return Array.from(text.matchAll(CASE_NAME), (match) => {
    const plaintiff = stripLeadingStopwords((match[1] ?? '').split(/\s+/)).join(' ')
    const defendant = (match[2] ?? '').replace(/(?<!\b(?:Inc|Co|Corp|Ltd|Bros|U\.S))\.$/, '')
    return plaintiff ? `${plaintiff} v. ${defendant}` : ''
  })
}

export function extractProperNouns(text: string): string[] {
  return Array.from(text.matchAll(PROPER_NOUN_RUN), (match) => {
    const words = stripLeadingStopwords(match[0].split(/\s+/))
    return words.length >= 2 ? words.join(' ') : ''
  })
}

function stripLeadingStopwords(words: string[]): string[] {
  const start = words.findIndex((word) => !RUN_STOPWORDS.has(word))
  return start === -1 ? [] : words.slice(start)
}

function agendaText(agenda: AgendaItem[]): string[] {
  return agenda.flatMap((item) => [item.label, item.description ?? ''])
}

function normalizePhrase(raw: string): string {
  const phrase = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'“”‘’(,;:]+|[\s"'“”‘’),;:]+$/g, '')
  if (phrase.length < 3 || phrase.length > MAX_SPEECH_PHRASE_CHARS) return ''
  return phrase
}
