import { SourcesPanel } from '../../../components/shared/SourcesPanel'
import { useHistoryStore } from '../../../stores/historyStore'
import { researchResultsFor, researchSourcesFor } from '../data/content'
import { ResearchActiveSearchBar } from './ResearchActiveSearchBar'
import { ResearchResultCard } from './ResearchResultCard'

interface ResearchActiveViewProps {
  id: string
}

export function ResearchActiveView({ id }: ResearchActiveViewProps) {
  const entry = useHistoryStore((s) => s.byMode.research.find((e) => e.id === id))
  const query = entry?.query ?? entry?.title ?? 'Untitled research'

  const sources = researchSourcesFor(id)
  const results = researchResultsFor(id, query)
  const idShort = id.length > 12 ? id.slice(0, 8) : id

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 py-8">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          The Bench Library · Case Research #{idShort}
        </span>
        <h1 className="font-display text-3xl leading-tight text-ink">{query}</h1>
        <DingbatRule />
        <p className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          {results.length} results · {sources.length} authorities
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col">
          <ResearchActiveSearchBar id={id} currentQuery={query} />
          <div className="flex flex-col">
            {results.map((r, i) => (
              <ResearchResultCard key={r.id} result={r} index={i} sources={sources} />
            ))}
          </div>
        </div>
        <SourcesPanel sources={sources} variant="research" />
      </div>
    </div>
  )
}

function DingbatRule() {
  return (
    <span
      aria-hidden="true"
      className="my-1 inline-flex items-center gap-3 font-display text-[12px] tracking-[0.4em] text-ink/40"
    >
      <span className="h-px flex-1 bg-ink/15" />
      <span className="flex items-center gap-1.5">
        <span className="h-1 w-1 rounded-full bg-ink/30" />
        <span className="h-1 w-1 rounded-full bg-ink/30" />
        <span className="h-1 w-1 rounded-full bg-ink/30" />
      </span>
      <span className="h-px flex-1 bg-ink/15" />
    </span>
  )
}
