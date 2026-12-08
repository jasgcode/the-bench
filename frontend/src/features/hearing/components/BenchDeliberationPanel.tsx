import { useState } from 'react'

import { useHearingSessionStore } from '../hooks/useHearingSession'
import type { DeliberationRound } from '../types'

/**
 * What the whole bench wanted to ask, one judge at a time.
 *
 * Five candidates side by side made every column a narrow strip of wrapped
 * text, and a long question stretched the panel past the height of everything
 * around it. The judges are a selector instead: pick one, read its question in
 * full. The spoken judge is marked on the selector and selected by default,
 * because that is the one the user just heard.
 *
 * The round-by-round wait progress is not here: `BenchProgressStrip` renders
 * in the live view by default, because the wait and the chosen judge are part
 * of the hearing. This panel, which replays the candidates' questions, stays
 * behind its setup opt-in.
 *
 * Candidates arrive as agent_question events regardless of questioning mode.
 * Rounds are live-only state, not part of the saved snapshot.
 */
export function BenchDeliberationPanel({ id }: { id: string }) {
  const rounds = useHearingSessionStore((s) => s.deliberations[id])
  if (!rounds || rounds.length === 0) return null
  const latest = rounds[rounds.length - 1]
  if (!latest) return null

  return (
    <section className="rounded-lg border border-border bg-bg">
      <div className="flex items-center justify-between gap-4 px-5 py-4">
        <span className="hearing-eyebrow">Bench deliberation</span>
        <span className="hearing-caption font-display">
          round {rounds.length} · {formatTime(latest.timestamp)}
        </span>
      </div>

      {/* Keyed by round so a new one remounts with its own spoken judge
          selected, instead of an effect resetting the index after paint. */}
      <RoundView key={latest.id} round={latest} />
    </section>
  )
}

function RoundView({ round }: { round: DeliberationRound }) {
  const spokenIndex = Math.max(
    round.candidates.findIndex((candidate) => candidate.selected),
    0,
  )
  const [index, setIndex] = useState(spokenIndex)

  const active = round.candidates[Math.min(index, round.candidates.length - 1)]
  if (!active) return null

  return (
    <div className="border-t border-border">
      <div
        role="tablist"
        aria-label="Judges on this round"
        className="flex flex-wrap gap-1.5 px-5 py-3"
      >
        {round.candidates.map((candidate, candidateIndex) => (
          <button
            key={`${candidate.agentId}-${candidateIndex}`}
            type="button"
            role="tab"
            aria-selected={candidateIndex === index}
            onClick={() => setIndex(candidateIndex)}
            data-active={candidateIndex === index ? 'true' : 'false'}
            className="
              hearing-caption flex min-w-0 items-center gap-2 rounded-full border px-3 py-1.5
              border-border text-muted transition-colors hover:bg-rail/50
              data-[active=true]:border-ink data-[active=true]:bg-ink data-[active=true]:text-bg
            "
          >
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: candidate.color }}
            />
            <span className="truncate">{candidate.agentName}</span>
            {candidate.selected && (
              <span
                title="Spoken to counsel"
                className="
                  ml-0.5 shrink-0 rounded-full bg-purple-100 px-1.5 font-display text-[10px]
                  uppercase tracking-[0.12em] text-purple-800
                "
              >
                Spoken
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="border-t border-border px-5 py-4">
        <p className="hearing-body">{active.question}</p>
        {active.questionType === 'counter' && (
          <span className="hearing-eyebrow mt-3 block">Counter-argument</span>
        )}
      </div>
    </div>
  )
}

function formatTime(timestamp: string): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
