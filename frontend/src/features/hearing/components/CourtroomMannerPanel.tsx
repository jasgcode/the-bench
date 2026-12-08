/* Courtroom manner: the silent decorum checker's report.
 *
 * While counsel is speaking the panel stays folded to one line so it cannot
 * pull attention from the bench. Once recording stops (and on a reopened
 * hearing) it opens into the full review. The student can toggle either way. */

import { useState } from 'react'
import { DisclosureIcon } from '../../../components/shared/icons'
import { type DecorumItem, type DecorumReport, decorumNeedsWork } from '../decorum'

interface CourtroomMannerPanelProps {
  report: DecorumReport | undefined
  /** True while counsel's microphone is live. */
  live: boolean
}

const STATUS_LABEL: Record<DecorumItem['status'], string> = {
  met: 'Done well',
  needs_work: 'Work on this',
  not_observed: 'Not heard',
}

const STATUS_CLASS: Record<DecorumItem['status'], string> = {
  met: 'text-success',
  needs_work: 'text-warning-ink',
  not_observed: 'text-muted',
}

export function CourtroomMannerPanel({ report, live }: CourtroomMannerPanelProps) {
  // null = follow the live state; a click pins the student's choice.
  const [pinned, setPinned] = useState<boolean | null>(null)
  if (!report) return null

  const expanded = pinned ?? !live
  const toWork = decorumNeedsWork(report).length
  const summary =
    toWork === 0
      ? 'Nothing to work on so far'
      : `${toWork} ${toWork === 1 ? 'thing' : 'things'} to work on`

  return (
    <section aria-label="Courtroom manner" className="rounded-lg border border-border bg-bg">
      <header className="flex items-center justify-between gap-3 px-6 py-4">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="courtroom-manner-body"
          onClick={() => setPinned(!expanded)}
          className="flex min-w-0 items-baseline gap-3 text-left"
        >
          <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            Courtroom manner
          </span>
          <span className="truncate font-display text-[11px] tracking-[0.04em] text-muted">
            {summary}
          </span>
          <span
            data-open={expanded ? 'true' : 'false'}
            className="flex shrink-0 self-center text-muted transition-transform duration-200 data-[open=true]:rotate-180"
          >
            <DisclosureIcon />
          </span>
        </button>
        {report.honorificUses > 0 ? (
          <span className="shrink-0 font-display text-[11px] tracking-[0.04em] text-muted">
            “Your Honor” ×{report.honorificUses}
          </span>
        ) : null}
      </header>

      {expanded ? (
        <div id="courtroom-manner-body" className="border-t border-border px-6 py-4">
          <p className="mb-4 text-[13px] leading-relaxed text-muted">
            A silent observer checks how you address the bench and handle its questions. It never
            interrupts.
          </p>
          <ul className="flex flex-col gap-4">
            {report.items.map((item) => (
              <MannerItem key={item.id} item={item} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

function MannerItem({ item }: { item: DecorumItem }) {
  const meta = item.detail || (item.count > 1 ? `${item.count} times` : '')
  return (
    <li className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[14px] font-medium text-ink">{item.title}</span>
        <span className={`font-display text-[11px] tracking-[0.04em] ${STATUS_CLASS[item.status]}`}>
          {STATUS_LABEL[item.status]}
        </span>
        {meta ? <span className="text-[12px] text-muted">{meta}</span> : null}
        {item.rubricRows?.length ? (
          <span className="text-[12px] text-muted">Rubric {item.rubricRows.join(', ')}</span>
        ) : null}
      </div>
      {item.status === 'needs_work' ? (
        <>
          <p className="text-[13px] leading-relaxed text-text">{item.guidance}</p>
          {item.notes.length > 0 ? (
            <ul className="list-disc pl-5 text-[13px] leading-relaxed text-muted">
              {item.notes.map((note, index) => (
                <li key={index}>{note}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </li>
  )
}
