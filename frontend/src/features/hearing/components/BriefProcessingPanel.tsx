import { useEffect, useState, type CSSProperties } from 'react'

interface BriefProcessingPanelProps {
  /** Filenames of the two briefs being parsed, in [plaintiff, defense] order. */
  briefs: [string, string] | null
  /**
   * The session's own progress line. Set when counsel sent one brief and The
   * Bench is writing the other: that run has a real boundary between reading
   * and drafting, so it is reported rather than guessed from a timer.
   */
  progress?: string | null
}

/**
 * The parse is one long server round trip with nothing to stream back, so the
 * only honest thing to show is that it is still running. Before this the sole
 * feedback was the button relabelling itself to "Reading the briefs...", which
 * on a slow Document Intelligence call read as a dead page.
 *
 * The stage list is a lie of omission, not a lie: those steps really do happen
 * in that order, we just don't get progress events for them. Timings are a
 * guess at the median parse, and the last stage is deliberately open-ended so a
 * slow run rests on "putting the analysis together" rather than claiming to be
 * finished while it isn't.
 */
const STAGES = [
  { label: 'Uploading the briefs', ms: 3000 },
  { label: 'Extracting the text', ms: 6000 },
  { label: 'Pulling out the claims and authorities', ms: 9000 },
  { label: 'Putting the analysis together', ms: Number.POSITIVE_INFINITY },
] as const

export function BriefProcessingPanel({ briefs, progress = null }: BriefProcessingPanelProps) {
  const stage = useStage()
  const label = progress || (STAGES[stage] ?? STAGES[STAGES.length - 1]!).label

  return (
    <section
      role="status"
      aria-live="polite"
      className="flex flex-col gap-5 rounded-lg border border-border bg-bg p-6"
    >
      <header className="flex flex-col gap-1">
        <p className="hearing-eyebrow">Pre-argument review · In progress</p>
        <p className="hearing-body max-w-xl">
          {label}
          <span aria-hidden="true">…</span>
        </p>
      </header>

      <div aria-hidden="true" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <ScanningDocument name={briefs?.[0] ?? "Appellant's brief"} delay={0} />
        <ScanningDocument name={briefs?.[1] ?? "Appellee's brief"} delay={600} />
      </div>
    </section>
  )
}

/** Advances through STAGES on a timer, holding on the final open-ended one. */
function useStage(): number {
  const [stage, setStage] = useState(0)

  useEffect(() => {
    const hold = STAGES[stage]?.ms
    if (hold === undefined || !Number.isFinite(hold)) return
    const timer = setTimeout(() => setStage((current) => current + 1), hold)
    return () => clearTimeout(timer)
  }, [stage])

  return stage
}

/**
 * A document card mid-read: a sweeping band over pulsing skeleton lines. The
 * dashed border and sizing echo the dropzone this replaces, so the step keeps
 * its shape while it works.
 */
function ScanningDocument({ name, delay }: { name: string; delay: number }) {
  return (
    <div className="flex min-h-[152px] flex-col gap-3 overflow-hidden rounded-lg border-2 border-dashed border-purple-500/60 bg-purple-50/40 p-5">
      <span className="truncate font-mono text-sm text-purple-800">{name}</span>
      <div
        className="brief-scan relative flex flex-1 flex-col justify-center gap-2 overflow-hidden"
        style={{ '--scan-delay': `${delay}ms` } as CSSProperties}
      >
        {LINE_WIDTHS.map((width, index) => (
          <span
            key={width}
            className="brief-line h-1.5 rounded-full bg-purple-500/50"
            style={{ width, animationDelay: `${delay + index * 220}ms` }}
          />
        ))}
      </div>
    </div>
  )
}

/** Ragged widths so the skeleton reads as prose rather than a progress bar. */
const LINE_WIDTHS = ['92%', '78%', '85%', '61%']
