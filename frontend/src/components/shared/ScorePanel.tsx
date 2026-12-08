/* Performance scoring panel shared by the live hearing (real, websocket-fed
 * scores) and the marketing homepage (a static demo turn). The hearing's
 * `Score` type is structurally compatible with `ScoreItem`, so it can be passed
 * straight through. */

import { useState } from 'react'

export interface ScoreItem {
  id: string
  label: string
  value: number
  delta: number
  hint: string
}

interface ScorePanelProps {
  scores: ScoreItem[]
  status: 'preparing' | 'ready' | 'error'
}

// Describes live scoring for engines that send `argument_score` frames. Keep
// the copy in step with the engine you run.
const SCORING_INFO: string[] = [
  'Each time you finish a turn that states a legal argument, a judge model grades it. It reads your words, the brief summary, the agenda topic, and any judge question you were answering. Then it scores four dimensions from 0 to 100.',
  'Legal reasoning counts most. It measures correct use of precedent, statutes, and legal logic. Responsiveness checks whether you answered the question that was actually asked. Clarity and persuasiveness weigh the same, a bit less.',
  'The headline number is the average of your four current scores. Each tile also shows the change from your previous turn, and the note under a score is a one-sentence comment from the same grading pass.',
  'A model assigns these scores, not a rubric checked by hand, so expect a few points of movement between turns.',
]

export function ScorePanel({ scores, status }: ScorePanelProps) {
  const [showInfo, setShowInfo] = useState(false)

  if (scores.length === 0) {
    return (
      <section aria-label="Performance scores" className="rounded-lg border border-border bg-bg">
        <header className="flex items-baseline justify-between border-b border-border px-6 py-4">
          <div className="flex items-baseline gap-3">
            <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
              Performance
            </span>
            <span className="font-display text-[11px] tracking-[0.04em] text-muted">
              {status === 'ready' ? 'Awaiting live scoring' : 'Backend setup pending'}
            </span>
            <InfoButton expanded={showInfo} onToggle={() => setShowInfo((v) => !v)} />
          </div>
        </header>
        {showInfo && <ScoringInfo />}
        <div className="px-6 py-8 text-[13.5px] leading-relaxed text-muted">
          Live scoring will populate this panel from websocket events after the hearing loop is
          connected.
        </div>
      </section>
    )
  }

  const overall = Math.round(scores.reduce((acc, s) => acc + s.value, 0) / scores.length)

  return (
    <section aria-label="Performance scores" className="rounded-lg border border-border bg-bg">
      <header className="flex items-baseline justify-between border-b border-border px-6 py-4">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            Performance
          </span>
          <span className="font-display text-[11px] tracking-[0.04em] text-muted">
            Live grading by the bench
          </span>
          <InfoButton expanded={showInfo} onToggle={() => setShowInfo((v) => !v)} />
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-display text-[28px] leading-none text-ink">{overall}</span>
          <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            /100
          </span>
        </div>
      </header>

      {showInfo && <ScoringInfo />}

      <div className="grid grid-cols-2 gap-px bg-border">
        {scores.map((score) => (
          <ScoreTile key={score.id} score={score} />
        ))}
      </div>
    </section>
  )
}

function InfoButton({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label="How scoring works"
      title="How scoring works"
      onClick={onToggle}
      className="self-center text-muted transition-colors hover:text-purple-700"
    >
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.2" fill="none" />
        <circle cx="7" cy="4.4" r="0.9" fill="currentColor" />
        <path d="M7 6.4v3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </button>
  )
}

function ScoringInfo() {
  return (
    <div className="border-b border-border bg-rail/40 px-6 py-4">
      <p className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
        How scoring works
      </p>
      <div className="mt-2 flex flex-col gap-2">
        {SCORING_INFO.map((paragraph) => (
          <p key={paragraph.slice(0, 32)} className="text-[12.5px] leading-relaxed text-text">
            {paragraph}
          </p>
        ))}
      </div>
    </div>
  )
}

function ScoreTile({ score }: { score: ScoreItem }) {
  const positive = score.delta >= 0
  return (
    <div className="flex flex-col gap-2 bg-bg px-6 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13.5px] text-text">{score.label}</span>
        <span
          data-positive={positive ? 'true' : 'false'}
          className="
            font-mono text-[11px] data-[positive=true]:text-purple-700
            data-[positive=false]:text-muted
          "
        >
          {positive ? '+' : ''}
          {score.delta}
        </span>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="font-display text-[26px] leading-none text-ink">{score.value}</span>
        <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
          /100
        </span>
      </div>
      <Meter value={score.value} />
      <p className="text-[12px] leading-snug text-muted">{score.hint}</p>
    </div>
  )
}

function Meter({ value }: { value: number }) {
  return (
    <div
      role="meter"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1 w-full rounded-full bg-border"
    >
      <div
        className="h-full rounded-full bg-purple-500 transition-[width] duration-500 ease-out"
        style={{ width: `${value}%` }}
      />
    </div>
  )
}
