import { FootnoteText } from '../../../components/shared/FootnoteText'
import type { JudgeDossier } from '../data/content'

interface JudgeDossierCardProps {
  dossier: JudgeDossier
}

export function JudgeDossierCard({ dossier }: JudgeDossierCardProps) {
  return (
    <article className="flex flex-col gap-6 rounded-lg border border-purple-300 bg-bg p-7">
      <header className="flex items-start gap-5">
        <span
          aria-hidden="true"
          className="
            inline-flex h-24 w-24 shrink-0 items-center justify-center rounded-full
            border border-ink/15 bg-purple-50 font-display text-[28px] tracking-[0.04em] text-ink
          "
        >
          {dossier.initials}
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
            Bench Profile
          </span>
          <h2 className="font-display text-3xl leading-tight text-ink">{dossier.name}</h2>
          <span className="font-display text-[11px] uppercase tracking-[0.1em] text-muted">
            {dossier.court} · Apptd {dossier.appointed} · {dossier.tenureYears} yrs on the bench
          </span>
        </div>
      </header>

      <FootnoteText
        text={dossier.bio}
        sources={dossier.sources}
        className="text-[14.5px] leading-relaxed text-text"
      />

      <Tendencies tendencies={dossier.tendencies} />

      <RecentRulings rulings={dossier.recentRulings} />
    </article>
  )
}

function Tendencies({ tendencies }: { tendencies: JudgeDossier['tendencies'] }) {
  return (
    <section className="flex flex-col gap-3">
      <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
        Tendencies
      </span>
      <ul className="flex flex-col gap-2.5">
        {tendencies.map((t) => (
          <li key={t.label} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13.5px] text-ink">{t.label}</span>
              <span className="font-mono text-[10.5px] tracking-[0.04em] text-muted">
                {String(t.weight).padStart(2, '0')}
              </span>
            </div>
            <span
              aria-hidden="true"
              className="relative block h-1.5 w-full overflow-hidden rounded-full bg-ink/10"
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-purple-300"
                style={{ width: `${Math.max(0, Math.min(100, t.weight))}%` }}
              />
            </span>
            <span className="text-[12px] leading-snug text-muted">{t.note}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RecentRulings({ rulings }: { rulings: JudgeDossier['recentRulings'] }) {
  return (
    <section className="flex flex-col gap-3">
      <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
        Recent rulings
      </span>
      <ul className="flex flex-col">
        {rulings.map((r, i) => (
          <li
            key={r.id}
            className="flex items-baseline gap-4 border-t border-border py-2.5 first:border-t-0 first:pt-0"
          >
            <span className="font-mono text-[10.5px] tracking-[0.04em] text-muted">{r.year}</span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-display text-[14.5px] leading-tight text-ink">{r.caption}</span>
              <span className="text-[12.5px] leading-snug text-text">{r.outcome}</span>
            </div>
            <span className="font-display text-[10.5px] tracking-[0.08em] text-muted">
              {String(i + 1).padStart(2, '0')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
