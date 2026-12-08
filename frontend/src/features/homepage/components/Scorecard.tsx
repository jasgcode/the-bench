import { ScorePanel, type ScoreItem } from '../../../components/shared/ScorePanel'

/* The product's characteristic artifact: the analysis it returns. This shows the
 * exact panel a hearing produces, populated with one demo turn, so the homepage
 * promises precisely what the live bench delivers, not a marketing mock-up. */

const demoScores: ScoreItem[] = [
  {
    id: 'structure',
    label: 'Logical structure',
    value: 86,
    delta: 6,
    hint: 'premise to holding, clean',
  },
  { id: 'citation', label: 'Citation accuracy', value: 91, delta: 9, hint: 'Rothgery on point' },
  { id: 'weight', label: 'Persuasive weight', value: 74, delta: 3, hint: 'concession well-placed' },
  { id: 'pace', label: 'Pace & delivery', value: 62, delta: -4, hint: 'rushed the distinction' },
]

export function Scorecard() {
  return (
    <section className="border-t border-border px-6 py-20 md:py-28">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 md:grid-cols-12 md:gap-16">
        {/* Thesis. */}
        <div className="md:col-span-5">
          <p className="text-[12px] font-medium uppercase tracking-[0.2em] text-muted">
            Oral-argument analysis
          </p>
          <h2
            className="mt-5 font-semibold tracking-[-0.03em] text-ink"
            style={{ fontSize: 'clamp(2rem, 4vw, 3.25rem)', lineHeight: 1.04 }}
          >
            Know exactly where the argument bent.
          </h2>
          <p
            className="mt-7 max-w-md font-light text-text"
            style={{ fontSize: '1.125rem', lineHeight: 1.6 }}
          >
            Argue against a live bench, then read the same panel it grades you on: every turn
            measured for structure, citation, weight, and pace. No vibes, a record you can work
            from.
          </p>
        </div>

        {/* The instrument, the live hearing's own scoring panel. */}
        <div className="md:col-span-7">
          <ScorePanel scores={demoScores} status="ready" />
        </div>
      </div>
    </section>
  )
}
