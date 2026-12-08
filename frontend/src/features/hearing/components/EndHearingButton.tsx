import { useState } from 'react'

interface EndHearingButtonProps {
  /** A socket is open and counsel has said something worth scoring. */
  canEnd: boolean
  onEnd: () => void
}

/**
 * Ends the argument for good and asks for the rubric evaluation. Two steps,
 * because the floor does not reopen: a stray click must not end a hearing.
 */
export function EndHearingButton({ canEnd, onEnd }: EndHearingButtonProps) {
  const [confirming, setConfirming] = useState(false)

  if (confirming) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="End the hearing">
        <span className="hearing-body-secondary text-text">
          End the hearing? You cannot argue further.
        </span>
        <button
          type="button"
          onClick={() => {
            setConfirming(false)
            onEnd()
          }}
          className="hearing-badge inline-flex min-h-11 items-center rounded-lg border border-ink bg-ink px-4 text-bg transition hover:opacity-90"
        >
          End and score my argument
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="hearing-badge inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-text transition hover:bg-rail"
        >
          Keep arguing
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      disabled={!canEnd}
      onClick={() => setConfirming(true)}
      className="
        hearing-badge inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border
        px-4 text-text transition hover:bg-rail
        disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent
      "
    >
      End hearing
    </button>
  )
}
