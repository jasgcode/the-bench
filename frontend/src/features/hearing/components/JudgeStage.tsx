import type { ReactNode } from 'react'
import type { StageCue, StageCueTone } from '../stageCue'

interface JudgeStageProps {
  /** The 3D judge, or its fallback. Fills the stage. */
  avatar: ReactNode
  cue: StageCue
  /** Current caption line; '' hides the caption box. */
  caption: string
  /** The judge's name, on a plate under the face as on a real bench. */
  nameplate?: string
  captionsEnabled: boolean
  onToggleCaptions: () => void
}

/**
 * The judge as the main stage of the live hearing.
 *
 * Testers asked for the face to dominate the screen while they argue, the way
 * a bench does in a real courtroom, with everything else one glance away.
 * Overlays are kept to two corners and the bottom edge so they never sit on
 * the face itself.
 */
export function JudgeStage({
  avatar,
  cue,
  caption,
  nameplate,
  captionsEnabled,
  onToggleCaptions,
}: JudgeStageProps) {
  const showCaption = captionsEnabled && caption !== ''
  return (
    <section
      aria-label="The bench"
      className="relative h-[min(58vh,560px)] min-h-[18rem] overflow-hidden rounded-xl border border-border bg-rail/60 sm:h-[min(68vh,720px)]"
    >
      <div className="absolute inset-0">{avatar}</div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 sm:p-4">
        <CueLight cue={cue} />
        <button
          type="button"
          aria-pressed={captionsEnabled}
          aria-label={captionsEnabled ? 'Hide judge captions' : 'Show judge captions'}
          title={captionsEnabled ? 'Hide captions' : 'Show captions'}
          onClick={onToggleCaptions}
          data-on={captionsEnabled ? 'true' : 'false'}
          className="
            pointer-events-auto inline-flex min-h-9 min-w-11 items-center justify-center rounded-md
            border border-border bg-bg/85 px-2.5 font-mono text-[12px] font-semibold tracking-[0.06em]
            text-muted backdrop-blur transition-colors hover:text-ink
            data-[on=true]:border-purple-700 data-[on=true]:bg-purple-700 data-[on=true]:text-bg
          "
        >
          CC
        </button>
      </div>

      {/* Caption above the nameplate in one column, so neither covers the
          other on a phone-width stage. */}
      {showCaption || nameplate ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-3 pb-3 sm:pb-4">
          {showCaption ? (
            <p
              data-testid="judge-caption"
              className="max-w-[44rem] rounded-md bg-black/75 px-3 py-1.5 text-center text-[17px] leading-snug text-white sm:text-[22px]"
            >
              {caption}
            </p>
          ) : null}
          {nameplate ? (
            <p
              data-testid="judge-nameplate"
              className="rounded-sm border border-border bg-bg/90 px-3 py-1 font-mono text-[12px] font-semibold uppercase tracking-[0.12em] text-ink backdrop-blur sm:text-[13px]"
            >
              {nameplate}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

const TONE_DOT: Record<StageCueTone, string> = {
  floor: 'bg-success',
  bench: 'bg-purple-600',
  conferring: 'bg-purple-500',
  low: 'bg-warning',
  expired: 'bg-danger',
  idle: 'bg-muted',
  offline: 'bg-muted',
}

const PULSING: ReadonlySet<StageCueTone> = new Set(['floor', 'bench', 'conferring', 'expired'])

function CueLight({ cue }: { cue: StageCue }) {
  return (
    <div
      data-testid="stage-cue"
      data-tone={cue.tone}
      className="
        inline-flex items-center gap-2 rounded-full border border-border bg-bg/85 px-3 py-1.5
        backdrop-blur data-[tone=expired]:border-danger data-[tone=low]:border-warning
      "
    >
      <span className="relative flex h-2.5 w-2.5">
        {PULSING.has(cue.tone) ? (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 motion-reduce:hidden ${TONE_DOT[cue.tone]}`}
          />
        ) : null}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${TONE_DOT[cue.tone]}`} />
      </span>
      {/* The label changes a handful of times a hearing; the clock changes
          every second and stays out of the live region. */}
      <span aria-live="polite" className="hearing-caption whitespace-nowrap text-ink">
        {cue.label}
      </span>
      {cue.time ? (
        <span
          aria-hidden="true"
          className="hearing-caption font-mono tabular-nums text-muted data-[tone=expired]:text-danger"
          data-tone={cue.tone}
        >
          {cue.time}
        </span>
      ) : null}
    </div>
  )
}
