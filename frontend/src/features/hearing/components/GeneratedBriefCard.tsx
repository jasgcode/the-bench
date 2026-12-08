import { useId, useState } from 'react'
import { DisclosureIcon } from '../../../components/shared/icons'
import type { HearingDocumentResult } from '../hooks/useHearingSession'
import type { UserRole } from '../types'
import { AiGeneratedBadge } from './AiGeneratedBadge'
import { GENERATED_BRIEF_DISCLAIMER, generatedBriefFile } from '../generatedBrief'

const ROLE_LABEL: Record<UserRole, string> = { appellant: 'Appellant', appellee: 'Appellee' }

interface GeneratedBriefCardProps {
  document: HearingDocumentResult
  /** The side the generated brief argues for. */
  role: UserRole
}

/**
 * The opposing brief The Bench drafted, readable in place and downloadable.
 * Counsel is about to argue against it, so it has to be inspectable, not just
 * summarised: the review panel shows what the bench took from it, this shows
 * what it actually says.
 */
export function GeneratedBriefCard({ document, role }: GeneratedBriefCardProps) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  const hasText = document.extractedText.trim().length > 0

  return (
    <section
      aria-label={`AI-generated ${ROLE_LABEL[role].toLowerCase()} brief`}
      className="rounded-lg border border-border bg-bg"
    >
      <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="hearing-label font-display">{ROLE_LABEL[role]}&apos;s brief</span>
            <AiGeneratedBadge />
          </div>
          <p className="hearing-caption">{GENERATED_BRIEF_DISCLAIMER}</p>
        </div>
        {hasText ? (
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => downloadGeneratedBrief(document, role)}
              className="hearing-body-secondary inline-flex min-h-9 items-center rounded-lg border border-field-border px-3 py-1.5 transition hover:bg-rail"
            >
              Download
            </button>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => setOpen((value) => !value)}
              className="hearing-body-secondary inline-flex min-h-9 items-center gap-2 rounded-lg border border-field-border px-3 py-1.5 transition hover:bg-rail"
            >
              {open ? 'Hide brief' : 'Read brief'}
              <span
                data-open={open ? 'true' : 'false'}
                className="flex text-muted transition-transform duration-200 data-[open=true]:rotate-180"
              >
                <DisclosureIcon />
              </span>
            </button>
          </div>
        ) : null}
      </div>
      {!hasText ? (
        <p className="hearing-caption border-t border-border px-5 py-3 text-muted">
          The brief text was not kept with this saved hearing.
        </p>
      ) : open ? (
        <div
          id={bodyId}
          className="hearing-body max-h-[60vh] overflow-y-auto whitespace-pre-wrap border-t border-border px-5 py-4"
        >
          {document.extractedText}
        </div>
      ) : null}
    </section>
  )
}

function downloadGeneratedBrief(document: HearingDocumentResult, role: UserRole) {
  const { filename, contents } = generatedBriefFile(document, role)
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/plain;charset=utf-8' }))
  const anchor = window.document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  // Revoked on the next tick: some browsers start the download asynchronously.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
