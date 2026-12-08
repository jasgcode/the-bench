// Courtroom-manner report from the backend's silent decorum checker.
//
// The `decorum_update` websocket frame carries the whole report each time, so
// the client keeps only the latest one. The same parser reads restored
// snapshots, which come back from storage and are bounded again here.

export type DecorumStatus = 'met' | 'needs_work' | 'not_observed'

export interface DecorumItem {
  id: string
  title: string
  guidance: string
  status: DecorumStatus
  /** How many slips were recorded for this item. */
  count: number
  /** Optional one-line summary, e.g. "3 of 4 answered directly". */
  detail: string
  /** Up to a few example notes, newest last. */
  notes: string[]
  /** Oral advocacy rubric rows this item is evidence for, e.g. ["6.2"]. */
  rubricRows?: string[]
}

export interface DecorumReport {
  counselTurns: number
  questionsAnswered: number
  honorificUses: number
  items: DecorumItem[]
}

const MAX_ITEMS = 16
const MAX_NOTES = 3
const MAX_TITLE_CHARS = 120
const MAX_GUIDANCE_CHARS = 600
const MAX_NOTE_CHARS = 240

const STATUSES: ReadonlySet<string> = new Set(['met', 'needs_work', 'not_observed'])

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function parseItem(value: unknown): DecorumItem | null {
  const raw = asRecord(value)
  if (!raw) return null
  const id = text(raw.id, MAX_TITLE_CHARS)
  const title = text(raw.title, MAX_TITLE_CHARS)
  const status = typeof raw.status === 'string' && STATUSES.has(raw.status) ? raw.status : null
  if (!id || !title || !status) return null
  const notes = Array.isArray(raw.notes) ? raw.notes : []
  const rows = raw.rubric_rows ?? raw.rubricRows
  const rubricRows = (Array.isArray(rows) ? rows : [])
    .map((row) => text(row, 8))
    .filter((row) => /^\d+\.\d+$/.test(row))
    .slice(0, 4)
  return {
    id,
    title,
    guidance: text(raw.guidance, MAX_GUIDANCE_CHARS),
    status: status as DecorumStatus,
    count: count(raw.count),
    detail: text(raw.detail, MAX_TITLE_CHARS),
    notes: notes
      .map((note) => text(note, MAX_NOTE_CHARS))
      .filter(Boolean)
      .slice(0, MAX_NOTES),
    ...(rubricRows.length > 0 ? { rubricRows } : {}),
  }
}

/**
 * Read a report from a `decorum_update` frame body (snake_case) or a restored
 * snapshot (camelCase). Returns undefined when nothing usable is there.
 */
export function parseDecorumReport(value: unknown): DecorumReport | undefined {
  const raw = asRecord(value)
  if (!raw || !Array.isArray(raw.items)) return undefined
  const items = raw.items
    .slice(0, MAX_ITEMS)
    .map(parseItem)
    .filter((item): item is DecorumItem => item !== null)
  if (items.length === 0) return undefined
  return {
    counselTurns: count(raw.counsel_turns ?? raw.counselTurns),
    questionsAnswered: count(raw.questions_answered ?? raw.questionsAnswered),
    honorificUses: count(raw.honorific_uses ?? raw.honorificUses),
    items,
  }
}

/** Items that need work, for the collapsed one-line hint. */
export function decorumNeedsWork(report: DecorumReport): DecorumItem[] {
  return report.items.filter((item) => item.status === 'needs_work')
}
