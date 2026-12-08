import { Fragment, useState } from 'react'
import { FootnoteText } from '../../../components/shared/FootnoteText'
import type { Source } from '../../../lib/sources'
import type { ResearchResult } from '../data/content'
import { DisclosureIcon } from '../../../components/shared/icons'

interface ResearchResultCardProps {
  result: ResearchResult
  index: number
  sources: Source[]
}

export function ResearchResultCard({ result, index, sources }: ResearchResultCardProps) {
  const [expanded, setExpanded] = useState(false)
  const sourceById = new Map(sources.map((s) => [s.id, s]))

  return (
    <article className="group/result flex flex-col gap-3 border-t border-border py-5 first:border-t-0 first:pt-0">
      <header className="flex items-baseline justify-between gap-4">
        <div className="flex min-w-0 items-baseline gap-4">
          <span className="font-display text-[11px] tracking-[0.08em] text-muted">
            {String(index + 1).padStart(2, '0')}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="font-display text-[20px] leading-tight text-ink">{result.caption}</h3>
            <span className="font-display text-[10.5px] uppercase tracking-[0.1em] text-muted">
              {result.jurisdiction} · {result.year}
            </span>
          </div>
        </div>
        <RelevanceBar value={result.relevance} />
      </header>

      <p className="text-[14.5px] leading-relaxed text-text">
        {result.passage.map((span, i) => {
          if (span.kind === 'text') return <Fragment key={i}>{span.text}</Fragment>
          if (span.kind === 'match') {
            return (
              <span key={i} className="rounded-sm bg-purple-50 px-0.5 text-ink">
                {span.text}
              </span>
            )
          }
          const source = sourceById.get(span.sourceId)
          if (!source) return null
          return (
            <sup
              key={i}
              title={source.citation}
              className="ml-0.5 font-display text-[10px] tracking-[0.04em] text-purple-700"
            >
              {source.marker}
            </sup>
          )
        })}
      </p>

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="
          flex items-center gap-1.5 self-start font-display text-[10.5px] uppercase
          tracking-[0.14em] text-muted transition-colors hover:text-ink
        "
      >
        {expanded ? 'Hide reasoning' : 'Show reasoning'}
        <span
          data-open={expanded ? 'true' : 'false'}
          className="flex transition-transform duration-200 data-[open=true]:rotate-180"
        >
          <DisclosureIcon size={10} />
        </span>
      </button>

      {expanded && (
        <FootnoteText
          text={result.reasoning}
          sources={sources}
          className="text-[13.5px] leading-relaxed text-text"
        />
      )}
    </article>
  )
}

function RelevanceBar({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="font-mono text-[10.5px] tracking-[0.04em] text-muted">
        {String(clamped).padStart(2, '0')}
      </span>
      <span
        aria-hidden="true"
        className="relative inline-block h-1 w-16 overflow-hidden rounded-full bg-ink/10"
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-purple-500"
          style={{ width: `${clamped}%` }}
        />
      </span>
    </div>
  )
}
