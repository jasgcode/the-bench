import { useId, useState } from 'react'
import type { RetryAvailability } from '../retryHearing'

interface RetryHearingButtonProps {
  /**
   * `restart` while the hearing is still being argued, where leaving costs the
   * student this attempt's score. `retry` once it has ended or is a saved
   * attempt, where nothing is lost.
   */
  variant: 'restart' | 'retry'
  availability: RetryAvailability
  /** The bench is still scoring this attempt; leaving now would lose the result. */
  scoring?: boolean
  onRetry: () => void
}

const PRIMARY =
  'hearing-badge inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-ink bg-ink px-4 text-bg transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
const SECONDARY =
  'hearing-badge inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border px-4 text-text transition hover:bg-rail'

/**
 * Argue the same hearing again from the beginning. The earlier attempt is
 * kept, so the only thing a student can lose is the score of an attempt they
 * leave unfinished. That case asks first.
 */
export function RetryHearingButton({
  variant,
  availability,
  scoring = false,
  onRetry,
}: RetryHearingButtonProps) {
  const [confirming, setConfirming] = useState(false)
  const noteId = useId()

  if (variant === 'restart') {
    if (availability.kind !== 'available') return null
    if (confirming) {
      return (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Start the hearing over"
        >
          <span className="hearing-body-secondary text-text">
            Start over? This attempt stays in your history, but it will not be scored.
          </span>
          <button
            type="button"
            onClick={() => {
              setConfirming(false)
              onRetry()
            }}
            className={PRIMARY}
          >
            Start over from the beginning
          </button>
          <button type="button" onClick={() => setConfirming(false)} className={SECONDARY}>
            Cancel
          </button>
        </div>
      )
    }
    return (
      <button type="button" onClick={() => setConfirming(true)} className={SECONDARY}>
        Start over
      </button>
    )
  }

  const note =
    availability.kind === 'unavailable'
      ? availability.reason
      : scoring
        ? 'You can retry once the evaluation has finished.'
        : 'Same briefs and setup. This attempt stays in your history.'

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
      <p id={noteId} className="hearing-body-secondary max-w-md text-muted">
        {note}
      </p>
      <button
        type="button"
        disabled={availability.kind === 'unavailable' || scoring}
        aria-describedby={noteId}
        onClick={onRetry}
        className={PRIMARY}
      >
        Retry this hearing
      </button>
    </div>
  )
}
