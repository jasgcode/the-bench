import type { ReactNode } from 'react'
import { HearingSetupStep } from './HearingSetupStep'

interface SetupStepHeaderProps {
  step: string
  title: string
  /** Right-aligned state for this step: "0 of 2", "15 min", "2 seated". */
  summary?: ReactNode
  /** One line under the title, flush with the step's body below it. */
  description?: string
  titleId?: string
}

/**
 * One header shape for every numbered setup step.
 *
 * The steps used to each invent their own: a bare row, a card button, a badge
 * floating beside a two-line stack. At a glance they read as four unrelated
 * widgets rather than one sequence.
 */
export function SetupStepHeader({
  step,
  title,
  summary,
  description,
  titleId,
}: SetupStepHeaderProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-3">
          <HearingSetupStep>{step}</HearingSetupStep>
          <span id={titleId} className="hearing-eyebrow">
            {title}
          </span>
        </span>
        {summary ? (
          <span className="hearing-caption font-display tracking-[0.04em]">{summary}</span>
        ) : null}
      </div>
      {/* Flush left, like the card it introduces. Indenting it under the title
          aligned it with nothing -- every step's body starts at the edge. */}
      {description ? <p className="hearing-body-secondary">{description}</p> : null}
    </div>
  )
}
