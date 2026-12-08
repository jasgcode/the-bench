/* The filled score sheet: every rubric row, its score, and the quoted moment
 * behind it. Rows the code changed (red flag, caps, set-asides) say why. */

import type {
  CitationCheck,
  DeliverySignals,
  EvaluationRow,
  EvaluationSection,
  HearingEvaluation,
  QuotedMoment,
} from '../evaluation'
import { formatAverage } from '../evaluation'

const SCORE_CLASS: Record<string, string> = {
  '3': 'border-success/40 text-success',
  '2': 'border-warning/60 text-warning-ink',
  '1': 'border-danger/50 text-danger',
  na: 'border-border text-muted',
  invalid: 'border-border text-muted',
}

// Which citation checks belong under which row of the sheet.
const CITATION_ROW: Record<CitationCheck['kind'], string> = {
  case: '2.3',
  holding: '2.3',
  record_fact: '3.1',
}

const CITATION_LABEL: Record<CitationCheck['status'], string> = {
  verified: 'Verified',
  contradicted: 'Contradicted by the briefs',
  unverified: 'Unverified',
}

export function EvaluationScoreSheet({ evaluation }: { evaluation: HearingEvaluation }) {
  return (
    <div className="flex flex-col gap-6">
      {evaluation.sections.map((section) => (
        <ScoreSection
          key={section.id}
          section={section}
          citations={evaluation.citations}
          delivery={evaluation.delivery}
        />
      ))}
    </div>
  )
}

function ScoreSection({
  section,
  citations,
  delivery,
}: {
  section: EvaluationSection
  citations: CitationCheck[]
  delivery: DeliverySignals | null
}) {
  return (
    <section aria-label={`Section ${section.id}: ${section.title}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-ink/25 pb-2">
        <h3 className="font-display text-[17px] text-ink">
          {section.id}. {section.title}
        </h3>
        <span className="font-display text-[13px] tabular-nums text-muted">
          Section average {formatAverage(section.average)}
        </span>
      </header>
      {section.question ? (
        <p className="mt-2 text-[13px] leading-relaxed text-muted">{section.question}</p>
      ) : null}
      <ol className="mt-3 flex flex-col divide-y divide-border">
        {section.rows.map((row) => (
          <ScoreRow
            key={row.id}
            row={row}
            citations={citations.filter((c) => CITATION_ROW[c.kind] === row.id)}
            delivery={row.id === '5.2' ? delivery : null}
          />
        ))}
      </ol>
    </section>
  )
}

function ScoreRow({
  row,
  citations,
  delivery,
}: {
  row: EvaluationRow
  citations: CitationCheck[]
  delivery: DeliverySignals | null
}) {
  const chipKey = row.status === 'scored' ? String(row.score) : row.status
  const chip = row.status === 'scored' ? String(row.score) : row.status === 'na' ? 'N/A' : '–'
  return (
    <li className="flex flex-col gap-2 py-3" aria-label={`Row ${row.id}: ${row.title}`}>
      <div className="flex items-start gap-3">
        <span
          aria-label={row.status === 'scored' ? `Score ${row.score}` : row.label}
          className={`flex h-8 w-11 shrink-0 items-center justify-center rounded-md border font-display text-[15px] tabular-nums ${SCORE_CLASS[chipKey] ?? ''}`}
        >
          {chip}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-[14px] font-medium text-ink">
              {row.id} {row.title}
            </span>
            <span className="font-display text-[11px] uppercase tracking-[0.1em] text-muted">
              {row.label}
            </span>
            {row.redFlag ? (
              <span className="rounded-full bg-danger-soft px-2 py-0.5 font-display text-[11px] text-danger">
                Red flag
              </span>
            ) : null}
          </div>
          {row.descriptor ? (
            <p className="mt-1 text-[13px] leading-relaxed text-text">{row.descriptor}</p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2 pl-14">
        {row.evidence.map((moment, index) => (
          <Quote key={`${moment.turn}-${index}`} moment={moment} />
        ))}
        {row.rationale ? (
          <p className="text-[13px] leading-relaxed text-muted">{row.rationale}</p>
        ) : null}
        {citations.length > 0 ? <Citations citations={citations} /> : null}
        {delivery ? <Delivery signals={delivery} /> : null}
        {row.adjustments.length > 0 ? (
          <ul className="flex flex-col gap-1 text-[12px] leading-relaxed text-muted">
            {row.adjustments.map((note, index) => (
              <li key={index} className="border-l-2 border-warning/60 pl-2">
                {note}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  )
}

export function Quote({ moment }: { moment: QuotedMoment }) {
  const who =
    moment.speaker === 'counsel' ? 'You' : moment.speaker === 'bench' ? 'Bench' : 'Other side'
  return (
    <figure className="border-l-2 border-purple-500/50 pl-3">
      <blockquote className="text-[13px] italic leading-relaxed text-text">
        “{moment.quote}”
      </blockquote>
      <figcaption className="mt-0.5 font-display text-[11px] tracking-[0.04em] text-muted">
        {who} · {moment.at || moment.turn}
      </figcaption>
    </figure>
  )
}

function Citations({ citations }: { citations: CitationCheck[] }) {
  return (
    <div>
      <p className="font-display text-[11px] uppercase tracking-[0.1em] text-muted">
        Checked against the briefs
      </p>
      <ul className="mt-1 flex flex-col gap-1.5 text-[13px] leading-relaxed">
        {citations.map((citation, index) => (
          <li key={index}>
            <span
              data-status={citation.status}
              className="font-medium data-[status=contradicted]:text-danger data-[status=unverified]:text-warning-ink data-[status=verified]:text-success"
            >
              {CITATION_LABEL[citation.status]}
            </span>
            : {citation.stated || citation.quote}
            {citation.note ? <span className="text-muted"> ({citation.note})</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Delivery({ signals }: { signals: DeliverySignals }) {
  const pace =
    signals.paceWpm === null
      ? 'not enough timed speech to measure'
      : `about ${Math.round(signals.paceWpm)} words a minute (${signals.paceLabel})`
  return (
    <div>
      <p className="font-display text-[11px] uppercase tracking-[0.1em] text-muted">
        Speech signals (approximate)
      </p>
      <ul className="mt-1 list-disc pl-5 text-[13px] leading-relaxed text-text">
        <li>Pace: {pace}.</li>
        <li>
          Longest stretch without a pause for the bench: {Math.round(signals.longestStretchSeconds)}{' '}
          seconds ({signals.longestStretchWords} words).
        </li>
        <li>
          Filler words heard: {signals.fillerCount} (speech recognition drops many, so this is a
          floor).
        </li>
      </ul>
    </div>
  )
}
