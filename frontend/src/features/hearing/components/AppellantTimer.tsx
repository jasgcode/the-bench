import type { AppellantTimerState } from '../hooks/useAppellantTimer'

export function AppellantTimer({ timer }: { timer: AppellantTimerState }) {
  if (timer.phase === 'hidden') return null

  const urgent = timer.phase === 'active' && timer.remainingSeconds <= 60
  const complete = timer.phase === 'complete' || timer.phase === 'skipped'

  return (
    <section
      aria-label="Time until the bench may ask questions"
      data-phase={timer.phase}
      className="
        @container overflow-hidden rounded-xl border border-border bg-bg shadow-sm
        data-[phase=active]:border-purple-600
        data-[phase=complete]:border-success/40
      "
    >
      {/* Laid out by its own width, not the viewport's: it sits in the narrow
          hearing rail on a wide screen. */}
      {/* The countdown itself is aria-hidden and re-renders four times a
          second; announcing it live would talk over everything. This region
          carries a coarse message that only changes a handful of times. */}
      <p aria-live="polite" className="sr-only">
        {timer.announcement}
      </p>
      <div className="flex flex-col gap-4 px-5 py-4 @md:flex-row @md:items-center @md:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="hearing-eyebrow">Oral argument</span>
            <span
              data-phase={timer.phase}
              className="
                hearing-badge inline-flex rounded-full px-2.5 py-0.5
                data-[phase=active]:bg-purple-50 data-[phase=active]:text-purple-800
                data-[phase=complete]:bg-purple-50 data-[phase=complete]:text-success
                data-[phase=pending]:bg-rail data-[phase=pending]:text-muted
                data-[phase=skipped]:bg-rail data-[phase=skipped]:text-muted
              "
            >
              {timer.label}
            </span>
          </div>
          <p className="hearing-body-secondary mt-1">{timer.detail}</p>
        </div>

        {timer.phase === 'pending' || timer.phase === 'active' ? (
          <div aria-hidden="true" className="flex shrink-0 items-center gap-4">
            <div className="relative flex h-16 w-16 items-center justify-center">
              <svg viewBox="0 0 36 36" className="h-16 w-16 -rotate-90">
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  className="stroke-border"
                  strokeWidth="2.5"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  className={urgent ? 'stroke-danger' : 'stroke-purple-700'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={`${Math.max(0, timer.progress) * 97.4} 97.4`}
                />
              </svg>
              <span
                className={`absolute font-mono text-base tabular-nums ${urgent ? 'text-danger' : 'text-ink'}`}
              >
                {timer.formattedRemaining}
              </span>
            </div>
            {/* The ring already carries the running number; this column gives
                it a label and the total rather than repeating the countdown. */}
            <div className="hidden min-w-[7rem] flex-col gap-1 @lg:flex">
              <span className="hearing-eyebrow">Until questions</span>
              <span className="hearing-caption font-mono tabular-nums">
                of {timer.formattedTotal}
              </span>
            </div>
          </div>
        ) : (
          <div
            data-complete={complete ? 'true' : 'false'}
            className="hearing-eyebrow flex shrink-0 items-center gap-2"
          >
            <CheckGlyph />
            {timer.phase === 'skipped' ? 'Open to questions' : 'Timer elapsed'}
          </div>
        )}
      </div>

      {timer.phase === 'active' ? (
        <div className="h-1 bg-rail">
          <div
            className={`h-full transition-[width] duration-300 ${urgent ? 'bg-danger' : 'bg-purple-700'}`}
            style={{ width: `${Math.max(0, timer.progress) * 100}%` }}
          />
        </div>
      ) : null}
    </section>
  )
}

function CheckGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="text-success">
      <path
        d="M2 6.5 4.8 9 10 3.5"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
