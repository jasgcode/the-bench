/* The end-of-hearing review: the overall rating, the filled score sheet, then
 * the five-part feedback, in the rubric's order. Shown after counsel ends the
 * hearing and on every reopen, since the evaluation is saved in the snapshot. */

import type { EvaluationState, HearingEvaluation } from '../evaluation'
import { formatAverage } from '../evaluation'
import { EvaluationFeedback } from './EvaluationFeedback'
import { EvaluationScoreSheet } from './EvaluationScoreSheet'

interface HearingEvaluationPanelProps {
  evaluation: HearingEvaluation | undefined
  state: EvaluationState | undefined
  /** Offered when a failed evaluation can be asked for again on this connection. */
  onRetry?: () => void
}

export function HearingEvaluationPanel({
  evaluation,
  state,
  onRetry,
}: HearingEvaluationPanelProps) {
  if (!evaluation && !state) return null

  return (
    <section
      aria-label="Oral argument evaluation"
      className="flex flex-col gap-6 rounded-lg border border-border bg-bg px-5 py-5 sm:px-7 sm:py-6"
    >
      {evaluation ? (
        <Overall evaluation={evaluation} />
      ) : (
        <Pending state={state} onRetry={onRetry} />
      )}
      {evaluation ? (
        <>
          <div>
            <h2 className="hearing-eyebrow mb-4">Score sheet</h2>
            <EvaluationScoreSheet evaluation={evaluation} />
          </div>
          <div>
            <h2 className="hearing-eyebrow mb-4">Feedback</h2>
            <EvaluationFeedback evaluation={evaluation} />
          </div>
        </>
      ) : null}
    </section>
  )
}

function Pending({ state, onRetry }: { state: EvaluationState | undefined; onRetry?: () => void }) {
  if (!state || state.kind === 'done') return null
  if (state.kind === 'running') {
    return (
      <div role="status" className="flex flex-col gap-1">
        <h2 className="hearing-eyebrow">Oral argument evaluation</h2>
        <p className="hearing-body">
          The bench is scoring your argument against the oral advocacy rubric. This takes about a
          minute; keep this page open.
        </p>
      </div>
    )
  }
  return (
    <div role="alert" className="flex flex-col gap-3">
      <h2 className="hearing-eyebrow">Oral argument evaluation</h2>
      <p className="hearing-body">{state.message}</p>
      {onRetry && (state.kind === 'error' || state.kind === 'interrupted') ? (
        <button
          type="button"
          onClick={onRetry}
          className="self-start rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-rail"
        >
          Try again
        </button>
      ) : null}
    </div>
  )
}

function Overall({ evaluation }: { evaluation: HearingEvaluation }) {
  const { overall, court } = evaluation
  return (
    <header className="flex flex-col gap-3">
      <h2 className="hearing-eyebrow">Oral argument evaluation</h2>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <p className="font-display text-2xl leading-tight text-ink sm:text-3xl">
          {overall.rating ?? 'Not enough to rate'}
        </p>
        <p className="font-display text-[15px] tabular-nums text-muted">
          Average {formatAverage(overall.average)} of 3
        </p>
      </div>
      {overall.courtReadyBlocked ? (
        <p className="text-[13px] leading-relaxed text-danger">
          The average reaches the top band, but a red flag means the rating cannot.
        </p>
      ) : null}
      <p className="text-[13px] leading-relaxed text-muted">
        {overall.scoredRows} rows scored, {overall.naRows} not tested
        {overall.invalidRows > 0
          ? `, ${overall.invalidRows} set aside because the evaluator gave no quote`
          : ''}
        . Section 6 scored against {court.origin === 'default' ? 'the' : 'your'} guide for{' '}
        {court.name}{' '}
        {court.origin !== 'default' ? (
          <span className="rounded-full bg-purple-50 px-2 py-0.5 font-display text-[11px] text-purple-700">
            Your version
          </span>
        ) : court.draft ? (
          <span className="rounded-full bg-warning-soft px-2 py-0.5 font-display text-[11px] text-warning-ink">
            Draft guide
          </span>
        ) : null}
      </p>
      {evaluation.notices.length > 0 ? (
        <ul className="list-disc pl-5 text-[12px] leading-relaxed text-muted">
          {evaluation.notices.map((notice, index) => (
            <li key={index}>{notice}</li>
          ))}
        </ul>
      ) : null}
    </header>
  )
}
