import type { Source } from '../../lib/sources'

interface SourcesPanelProps {
  sources: Source[]
  variant: 'research' | 'judge-search'
}

const HEADING: Record<SourcesPanelProps['variant'], string> = {
  research: 'Authorities cited',
  'judge-search': 'Sources & opinions',
}

export function SourcesPanel({ sources, variant }: SourcesPanelProps) {
  return (
    <aside className="flex flex-col gap-4 rounded-lg border border-ink/15 bg-bg p-5">
      <header className="flex items-baseline justify-between">
        <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          {HEADING[variant]}
        </span>
        <span className="font-mono text-[10.5px] text-muted">{sources.length}</span>
      </header>
      <ol className="flex flex-col gap-3">
        {sources.map((source) => (
          <li key={source.id} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="
                mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center
                rounded-full bg-purple-50 px-1.5 font-display text-[11px] tracking-[0.04em]
                text-purple-700
              "
            >
              {source.marker}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-display text-[13.5px] leading-snug text-ink">
                {source.citation}
              </span>
              <span className="font-display text-[10.5px] uppercase tracking-[0.1em] text-muted">
                {source.court} · {source.year}
              </span>
              {source.pinpoint && (
                <span className="font-mono text-[10.5px] text-muted">{source.pinpoint}</span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  )
}
