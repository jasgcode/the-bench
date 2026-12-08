import { SourcesPanel } from '../../../components/shared/SourcesPanel'
import { useHistoryStore } from '../../../stores/historyStore'
import { dossierFor } from '../data/content'
import { JudgeDossierCard } from './JudgeDossierCard'
import { RelatedJudgesList } from './RelatedJudgesList'

interface JudgeSearchActiveViewProps {
  id: string
}

export function JudgeSearchActiveView({ id }: JudgeSearchActiveViewProps) {
  const entry = useHistoryStore((s) => s.byMode['judge-search'].find((e) => e.id === id))
  const query = entry?.query ?? entry?.title ?? 'Untitled search'

  const dossier = dossierFor(id, query)
  const idShort = id.length > 12 ? id.slice(0, 8) : id

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 py-8">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          The Bench Directory · #{idShort}
        </span>
        <h1 className="font-display text-3xl leading-tight text-ink">{dossier.name}</h1>
        <DottedRule />
        <p className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          Searched: "{query}" · {dossier.sources.length} sources
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-8">
          <JudgeDossierCard dossier={dossier} />
          <RelatedJudgesList related={dossier.related} sources={dossier.sources} />
        </div>
        <SourcesPanel sources={dossier.sources} variant="judge-search" />
      </div>
    </div>
  )
}

function DottedRule() {
  return (
    <span
      aria-hidden="true"
      className="my-1 block h-[5px] w-full max-w-[26rem]"
      style={{
        backgroundImage: 'radial-gradient(circle, currentColor 0.7px, transparent 0.9px)',
        backgroundSize: '6px 5px',
        backgroundRepeat: 'repeat-x',
        color: 'rgb(26 22 37 / 0.45)',
      }}
    />
  )
}
