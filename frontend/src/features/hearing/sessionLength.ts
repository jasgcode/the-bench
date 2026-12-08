/**
 * The uninterrupted opening, in seconds. Two minutes, not the whole hearing.
 *
 * This used to be derived from the session length, so a default 15-minute
 * hearing silenced the bench for all fifteen minutes and the panel looked
 * broken. The opening block and the length of the hearing are separate
 * decisions, and counsel picks this one directly.
 */
export const DEFAULT_OPENING_BLOCK_SEC = 120

/** The backend clamps to this range; the form clamps to the same one. */
export const MAX_OPENING_BLOCK_SEC = 3600

/**
 * Counsel's window to answer a bench question, in seconds, counted from their
 * first words back. It was 0: the bench cut in on the first sentence of every
 * answer, so a student could never finish one. Then 15. It is now the
 * "Medium" answer-length option in the judge instructions (about 80 words,
 * the standard appellate expectation), so a fresh form is the default bench.
 */
export const DEFAULT_INTERRUPTION_DELAY_SEC = 30

export function sessionLengthToSeconds(value: string): number {
  const match = /^(\d+)min$/.exec(value)
  if (!match) return 900
  const minutes = Number(match[1])
  return Number.isFinite(minutes) ? minutes * 60 : 900
}

export function formatTimerSeconds(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}
