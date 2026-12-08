// End-of-hearing evaluation against the oral advocacy rubric.
//
// The engine scores the hearing (see backend/engine/contract.py,
// HearingSession.end). It arrives once, on a `hearing_evaluation`
// websocket frame (snake_case), and is saved in the hearing snapshot
// (camelCase). The same parser reads both and re-applies every bound, so a
// tampered or oversized snapshot cannot blow the 800 KiB budget.

export type RowStatus = 'scored' | 'na' | 'invalid'
export type Speaker = 'counsel' | 'bench' | 'opponent'

export interface QuotedMoment {
  turn: string
  /** m:ss from the start of the hearing. */
  at: string
  speaker: Speaker
  quote: string
}

export interface EvaluationRow {
  id: string
  title: string
  summary: string
  score: 1 | 2 | 3 | null
  status: RowStatus
  label: string
  descriptor: string
  rationale: string
  evidence: QuotedMoment[]
  /** What the code changed and why: red-flag override, caps, set-asides. */
  adjustments: string[]
  redFlag: boolean
}

export interface EvaluationSection {
  id: string
  title: string
  question: string
  average: number | null
  rows: EvaluationRow[]
}

export interface RedFlagMoment extends QuotedMoment {
  id: string
  row: string
  text: string
  note: string
}

export type CitationStatus = 'verified' | 'contradicted' | 'unverified'

export interface CitationCheck extends QuotedMoment {
  kind: 'case' | 'holding' | 'record_fact'
  stated: string
  status: CitationStatus
  source: string
  note: string
}

export interface DeliverySignals {
  paceWpm: number | null
  paceLabel: string
  longestStretchSeconds: number
  longestStretchWords: number
  longStretches: number
  fillerCount: number
  fillerPer100Words: number
}

export interface HearingEvaluation {
  rubricVersion: number
  rubricTitle: string
  court: {
    id: string
    name: string
    draft: boolean
    /** Which guide scored Section 6: the shipped draft, or the user's own version. */
    origin: 'default' | 'customized' | 'custom'
  }
  sections: EvaluationSection[]
  overall: {
    average: number | null
    rating: string | null
    courtReadyBlocked: boolean
    scoredRows: number
    naRows: number
    invalidRows: number
  }
  redFlags: RedFlagMoment[]
  citations: CitationCheck[]
  feedback: {
    strengths: (QuotedMoment & { why: string })[]
    priorities: (QuotedMoment & { missing: string; betterAnswer: string })[]
    decorumFixes: (QuotedMoment & { row: string; fix: string })[]
    drill: { prepare: string; practice: string } | null
  }
  delivery: DeliverySignals | null
  notices: string[]
}

/** Where the evaluation stands for this hearing, as the UI shows it. */
export type EvaluationState =
  | { kind: 'running' }
  | { kind: 'done' }
  | { kind: 'insufficient' | 'limit' | 'unavailable' | 'error' | 'interrupted'; message: string }

const MAX_SECTIONS = 8
const MAX_ROWS = 10
const MAX_EVIDENCE = 3
const MAX_ADJUSTMENTS = 6
const MAX_LIST = 40
const MAX_SHORT = 200
const MAX_TEXT = 600
const MAX_QUOTE = 500

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null
}

/** A field by its snake_case (frame) or camelCase (snapshot) name. */
function pick(raw: JsonRecord, snake: string, camel: string): unknown {
  return raw[snake] ?? raw[camel]
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function count(value: unknown): number {
  const n = num(value)
  return n !== null && n > 0 ? Math.floor(n) : 0
}

function list<T>(value: unknown, max: number, parse: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return []
  return value
    .slice(0, max)
    .map(parse)
    .filter((item): item is T => item !== null)
}

const SPEAKERS: ReadonlySet<string> = new Set(['counsel', 'bench', 'opponent'])

function moment(raw: JsonRecord): QuotedMoment | null {
  const quote = text(raw.quote, MAX_QUOTE)
  if (!quote) return null
  const speaker = typeof raw.speaker === 'string' && SPEAKERS.has(raw.speaker) ? raw.speaker : null
  return {
    turn: text(raw.turn, 12),
    at: text(raw.at, 12),
    speaker: (speaker ?? 'counsel') as Speaker,
    quote,
  }
}

function parseMoment(value: unknown): QuotedMoment | null {
  const raw = asRecord(value)
  return raw ? moment(raw) : null
}

function parseRow(value: unknown): EvaluationRow | null {
  const raw = asRecord(value)
  if (!raw) return null
  const id = text(raw.id, 12)
  const status = raw.status === 'scored' || raw.status === 'na' ? raw.status : 'invalid'
  const score = raw.score === 1 || raw.score === 2 || raw.score === 3 ? raw.score : null
  if (!id) return null
  return {
    id,
    title: text(raw.title, MAX_SHORT),
    summary: text(raw.summary, MAX_TEXT),
    // A "scored" row without a usable score is not trusted as scored.
    score: status === 'scored' ? score : null,
    status: status === 'scored' && score === null ? 'invalid' : status,
    label: text(raw.label, MAX_SHORT),
    descriptor: text(raw.descriptor, MAX_TEXT),
    rationale: text(raw.rationale, MAX_TEXT),
    evidence: list(raw.evidence, MAX_EVIDENCE, parseMoment),
    adjustments: list(raw.adjustments, MAX_ADJUSTMENTS, (item) => text(item, MAX_TEXT) || null),
    redFlag: pick(raw, 'red_flag', 'redFlag') === true,
  }
}

function parseSection(value: unknown): EvaluationSection | null {
  const raw = asRecord(value)
  if (!raw) return null
  const rows = list(raw.rows, MAX_ROWS, parseRow)
  if (!text(raw.id, 12) || rows.length === 0) return null
  return {
    id: text(raw.id, 12),
    title: text(raw.title, MAX_SHORT),
    question: text(raw.question, MAX_TEXT),
    average: num(raw.average),
    rows,
  }
}

function parseRedFlag(value: unknown): RedFlagMoment | null {
  const raw = asRecord(value)
  const base = raw ? moment(raw) : null
  if (!raw || !base) return null
  return {
    ...base,
    id: text(raw.id, 64),
    row: text(raw.row, 12),
    text: text(raw.text, MAX_TEXT),
    note: text(raw.note, MAX_TEXT),
  }
}

const KINDS: ReadonlySet<string> = new Set(['case', 'holding', 'record_fact'])
const CITATION_STATUSES: ReadonlySet<string> = new Set(['verified', 'contradicted', 'unverified'])

function parseCitation(value: unknown): CitationCheck | null {
  const raw = asRecord(value)
  const base = raw ? moment(raw) : null
  if (!raw || !base || typeof raw.kind !== 'string' || !KINDS.has(raw.kind)) return null
  const status =
    typeof raw.status === 'string' && CITATION_STATUSES.has(raw.status) ? raw.status : 'unverified'
  return {
    ...base,
    kind: raw.kind as CitationCheck['kind'],
    stated: text(raw.stated, MAX_TEXT),
    status: status as CitationStatus,
    source: text(raw.source, 32),
    note: text(raw.note, MAX_TEXT),
  }
}

function parseDelivery(value: unknown): DeliverySignals | null {
  const raw = asRecord(value)
  if (!raw) return null
  return {
    paceWpm: num(pick(raw, 'pace_wpm', 'paceWpm')),
    paceLabel: text(pick(raw, 'pace_label', 'paceLabel'), 32),
    longestStretchSeconds: num(pick(raw, 'longest_stretch_seconds', 'longestStretchSeconds')) ?? 0,
    longestStretchWords: count(pick(raw, 'longest_stretch_words', 'longestStretchWords')),
    longStretches: count(pick(raw, 'long_stretches', 'longStretches')),
    fillerCount: count(pick(raw, 'filler_count', 'fillerCount')),
    fillerPer100Words: num(pick(raw, 'filler_per_100_words', 'fillerPer100Words')) ?? 0,
  }
}

/**
 * Read an evaluation from a `hearing_evaluation` frame's `evaluation` (snake_case)
 * or a restored snapshot (camelCase). Undefined when nothing usable is there.
 */
export function parseHearingEvaluation(value: unknown): HearingEvaluation | undefined {
  const raw = asRecord(value)
  if (!raw) return undefined
  const sections = list(raw.sections, MAX_SECTIONS, parseSection)
  if (sections.length === 0) return undefined
  const court = asRecord(raw.court) ?? {}
  const overall = asRecord(raw.overall) ?? {}
  const feedback = asRecord(raw.feedback) ?? {}
  const drill = asRecord(feedback.drill)
  return {
    rubricVersion: count(pick(raw, 'rubric_version', 'rubricVersion')),
    rubricTitle: text(pick(raw, 'rubric_title', 'rubricTitle'), MAX_SHORT),
    court: {
      id: text(court.id, 64),
      name: text(court.name, MAX_SHORT),
      // Anything but an explicit false stays a draft, as on the server.
      draft: court.draft !== false,
      origin: court.origin === 'customized' || court.origin === 'custom' ? court.origin : 'default',
    },
    sections,
    overall: {
      average: num(overall.average),
      rating: text(overall.rating, MAX_SHORT) || null,
      courtReadyBlocked: pick(overall, 'court_ready_blocked', 'courtReadyBlocked') === true,
      scoredRows: count(pick(overall, 'scored_rows', 'scoredRows')),
      naRows: count(pick(overall, 'na_rows', 'naRows')),
      invalidRows: count(pick(overall, 'invalid_rows', 'invalidRows')),
    },
    redFlags: list(pick(raw, 'red_flags', 'redFlags'), MAX_LIST, parseRedFlag),
    citations: list(raw.citations, MAX_LIST, parseCitation),
    feedback: {
      strengths: list(feedback.strengths, 2, (item) => {
        const r = asRecord(item)
        const base = r ? moment(r) : null
        return r && base ? { ...base, why: text(r.why, MAX_TEXT) } : null
      }),
      priorities: list(feedback.priorities, 2, (item) => {
        const r = asRecord(item)
        const base = r ? moment(r) : null
        return r && base
          ? {
              ...base,
              missing: text(r.missing, MAX_TEXT),
              betterAnswer: text(pick(r, 'better_answer', 'betterAnswer'), MAX_TEXT),
            }
          : null
      }),
      decorumFixes: list(pick(feedback, 'decorum_fixes', 'decorumFixes'), 8, (item) => {
        const r = asRecord(item)
        const base = r ? moment(r) : null
        return r && base ? { ...base, row: text(r.row, 12), fix: text(r.fix, MAX_TEXT) } : null
      }),
      drill: drill
        ? { prepare: text(drill.prepare, MAX_TEXT), practice: text(drill.practice, MAX_TEXT) }
        : null,
    },
    delivery: parseDelivery(raw.delivery),
    notices: list(raw.notices, 8, (item) => text(item, MAX_TEXT) || null),
  }
}

const STATE_KINDS: ReadonlySet<string> = new Set([
  'insufficient',
  'limit',
  'unavailable',
  'error',
  'interrupted',
])

/** The status half of a `hearing_evaluation` frame. */
export function parseEvaluationState(value: unknown): EvaluationState | undefined {
  const raw = asRecord(value)
  if (!raw || typeof raw.status !== 'string') return undefined
  if (raw.status === 'running') return { kind: 'running' }
  if (raw.status === 'done') return { kind: 'done' }
  if (STATE_KINDS.has(raw.status)) {
    return {
      kind: raw.status as Exclude<EvaluationState['kind'], 'running' | 'done'>,
      message: text(raw.message, MAX_TEXT) || 'The evaluation could not be completed.',
    }
  }
  return undefined
}

/** Two decimals, the way the rubric's bands are written. */
export function formatAverage(average: number | null): string {
  return average === null ? 'Not rated' : average.toFixed(2)
}
