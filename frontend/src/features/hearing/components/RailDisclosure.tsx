import { useId, useState, type ReactNode } from 'react'
import { DisclosureIcon } from '../../../components/shared/icons'

/** Wide screens show the rail beside the stage, where there is room to keep it open. */
const WIDE_QUERY = '(min-width: 1280px)'

function startsOpen(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(WIDE_QUERY).matches
    : true
}

/**
 * A secondary group in the hearing rail. Open beside the stage on wide
 * screens; folded on a phone, where it stacks under the judge and would
 * otherwise push the transcript a screen away.
 */
export function RailDisclosure({
  title,
  summary,
  children,
}: {
  title: string
  summary?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(startsOpen)
  const bodyId = useId()
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 rounded-lg border border-border bg-bg px-5 py-3 text-left transition-colors hover:bg-rail/40"
      >
        <span className="hearing-eyebrow flex-1">{title}</span>
        {summary ? <span className="hearing-caption">{summary}</span> : null}
        <span
          data-open={open ? 'true' : 'false'}
          className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
        >
          <DisclosureIcon />
        </span>
      </button>
      {open ? (
        <div id={bodyId} className="flex flex-col gap-4">
          {children}
        </div>
      ) : null}
    </div>
  )
}
