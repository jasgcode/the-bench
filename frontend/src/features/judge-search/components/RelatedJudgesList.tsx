import { FootnoteText } from '../../../components/shared/FootnoteText'
import type { Source } from '../../../lib/sources'
import type { RelatedJudge } from '../data/content'

interface RelatedJudgesListProps {
  related: RelatedJudge[]
  sources: Source[]
}

export function RelatedJudgesList({ related, sources }: RelatedJudgesListProps) {
  if (related.length === 0) return null

  return (
    <section className="flex flex-col gap-3">
      <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
        Related on the bench
      </span>
      <ul className="flex flex-col">
        {related.map((judge, i) => (
          <li key={judge.id}>
            <RelatedRow judge={judge} firstInGroup={i === 0} sources={sources} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function RelatedRow({
  judge,
  firstInGroup,
  sources,
}: {
  judge: RelatedJudge
  firstInGroup: boolean
  sources: Source[]
}) {
  return (
    <div
      className="flex items-start gap-4 border-t border-border py-3.5"
      style={{ borderTopWidth: firstInGroup ? '0' : undefined }}
    >
      <span
        aria-hidden="true"
        className="
          inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full
          border border-ink/15 bg-bg text-[12px] font-medium tracking-[0.04em] text-ink
        "
      >
        {judge.initials}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="truncate text-[14.5px] text-ink">{judge.name}</span>
          <span className="font-mono text-[10.5px] tracking-[0.04em] text-muted">
            {String(judge.similarity).padStart(2, '0')}% match
          </span>
        </div>
        <span className="font-display text-[10.5px] uppercase tracking-[0.1em] text-muted">
          {judge.court}
        </span>
        <FootnoteText
          text={judge.reason}
          sources={sources}
          className="text-[12.5px] leading-snug text-text"
        />
      </div>
    </div>
  )
}
