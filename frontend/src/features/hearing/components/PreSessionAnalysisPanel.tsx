import { useState } from 'react'

import type { StructuredBriefAnalysis } from '../types'
import { AiGeneratedBadge } from './AiGeneratedBadge'

interface PreSessionAnalysisPanelProps {
  plaintiff: StructuredBriefAnalysis | null
  defense: StructuredBriefAnalysis | null
  /** False while a numbered setup step is still outstanding. */
  canStart: boolean
  onStartWithoutAnalysis: () => void
  /** The side The Bench drafted, labelled wherever its analysis shows. */
  generatedSide?: 'plaintiff' | 'defense' | null
}

export function PreSessionAnalysisPanel({
  plaintiff,
  defense,
  canStart,
  onStartWithoutAnalysis,
  generatedSide = null,
}: PreSessionAnalysisPanelProps) {
  return (
    <section className="rounded-lg border border-border bg-bg p-6">
      <header className="flex flex-col gap-2">
        <p className="hearing-eyebrow">Pre-argument review</p>
        <h2 className="font-display text-2xl text-ink">Record analysis before you argue</h2>
        <p className="hearing-body max-w-2xl">
          The bench read both briefs and pulled out the claims, the strongest points, and the weak
          ones. Take a side at a time. Starting without this drops the summaries; the hearing still
          runs on the briefs themselves.
        </p>
      </header>

      <SideSelector plaintiff={plaintiff} defense={defense} generatedSide={generatedSide} />

      <div className="mt-6 flex justify-end">
        {/* The sticky Begin argument button is the way forward. This one only
            exists to drop the analysis from the session before opening. */}
        <button
          type="button"
          disabled={!canStart}
          onClick={onStartWithoutAnalysis}
          className="hearing-body-secondary inline-flex min-h-11 items-center justify-center rounded-lg border border-field-border px-5 py-2.5 transition hover:bg-rail disabled:cursor-not-allowed disabled:border-border disabled:text-muted"
        >
          Start without this analysis
        </button>
      </div>
    </section>
  )
}

/**
 * One side at a time, chosen from a two-tab selector.
 *
 * Side by side put two dense summaries in half-width columns, so both wrapped
 * hard and the panel ran to whichever side was longer. Nobody reads them in
 * parallel anyway: you read your own case, then the other one.
 */
function SideSelector({
  plaintiff,
  defense,
  generatedSide,
}: {
  plaintiff: StructuredBriefAnalysis | null
  defense: StructuredBriefAnalysis | null
  generatedSide: 'plaintiff' | 'defense' | null
}) {
  const sides = [
    { key: 'plaintiff' as const, label: 'Appellant', analysis: plaintiff },
    { key: 'defense' as const, label: 'Appellee', analysis: defense },
  ]
  const [active, setActive] = useState<'plaintiff' | 'defense'>('plaintiff')
  const shown = sides.find((side) => side.key === active) ?? sides[0]!

  return (
    <div className="mt-6">
      <div role="tablist" aria-label="Briefed sides" className="flex flex-wrap gap-1.5">
        {sides.map((side) => (
          <button
            key={side.key}
            type="button"
            role="tab"
            aria-selected={side.key === active}
            onClick={() => setActive(side.key)}
            data-active={side.key === active ? 'true' : 'false'}
            className="
              hearing-caption rounded-full border border-border px-3 py-1.5 text-muted
              transition-colors hover:bg-rail/50
              data-[active=true]:border-ink data-[active=true]:bg-ink data-[active=true]:text-bg
            "
          >
            {side.label}
            {side.key === generatedSide ? ' · AI-generated' : ''}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <SideAnalysisCard
          title={`${shown.label} summary`}
          analysis={shown.analysis}
          generated={shown.key === generatedSide}
        />
      </div>
    </div>
  )
}

function SideAnalysisCard({
  title,
  analysis,
  generated,
}: {
  title: string
  analysis: StructuredBriefAnalysis | null
  generated: boolean
}) {
  const heading = (
    <h3 className="hearing-label flex flex-wrap items-center gap-2">
      {title}
      {generated ? <AiGeneratedBadge /> : null}
    </h3>
  )
  if (!analysis) {
    return (
      <article className="rounded-lg border border-border bg-rail/40 p-5">
        {heading}
        <p className="hearing-body-secondary mt-3 text-muted">
          Structured analysis is not available for this brief yet.
        </p>
      </article>
    )
  }

  return (
    <article className="rounded-lg border border-border bg-rail/40 p-5">
      {heading}
      {analysis.summary ? <p className="hearing-body mt-3">{analysis.summary}</p> : null}
      <AnalysisList title="Parties" items={analysis.parties} />
      <AnalysisList title="Claims" items={analysis.claims} />
      <AnalysisList title="Argument points" items={analysis.argumentBullets} />
      <AnalysisList title="Strengths" items={analysis.strengths} />
      <AnalysisList title="Weaknesses" items={analysis.weaknesses} />
    </article>
  )
}

function AnalysisList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div className="mt-4">
      <h4 className="hearing-eyebrow">{title}</h4>
      <ul className="hearing-body mt-2 list-disc space-y-1 pl-5">
        {items.map((item) => (
          <li key={`${title}-${item}`}>{item}</li>
        ))}
      </ul>
    </div>
  )
}
