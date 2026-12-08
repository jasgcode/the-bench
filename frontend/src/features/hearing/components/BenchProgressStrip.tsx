import { useShallow } from 'zustand/react/shallow'

import { CheckIcon } from '../../../components/shared/icons'
import { useHearingSessionStore } from '../hooks/useHearingSession'
import type { BenchProgress } from '../benchProgress'

type ChipState = 'waiting' | 'completed' | 'chosen'

/**
 * Where each judge is in the current round.
 *
 * Full accuracy waits for the whole panel before anything is spoken, which is
 * a long silence. The roster comes from the seated panel rather than from the
 * progress events, so the card exists before the first judge reports and the
 * user can see who is on the bench while they are still speaking.
 *
 * A judge is only marked once its own completion event has arrived, and the
 * chip carries the position that event held in the round. Panel order and
 * completion order are different facts, and showing the first as the second
 * told the user a judge had finished when it had not.
 *
 * It never shows a question. The winner is chosen after every judge reports,
 * so revealing candidates here would give away the outcome; they stay in the
 * deliberation view above.
 */
export function BenchProgressStrip({ id }: { id: string }) {
  // Select stored references only. Mapping to names inside the selector builds
  // a fresh array on every call, which useShallow can never match, and the
  // component re-renders until React gives up.
  const bench = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      if (session?.questioningMode !== 'full_accuracy') return null
      // No round runs after the hearing ends; "The bench is listening" above
      // the evaluation read as if the floor were still open.
      if (session.ended) return null
      return { agents: session.panelAgents, progress: session.benchProgress ?? null }
    }),
  )

  if (!bench || bench.agents.length === 0) return null

  const agents = bench.agents
  const progress: BenchProgress | null = bench.progress
  const completedAgentIds = progress?.completedAgentIds ?? []
  const chosenAgentId = progress?.kind === 'chosen' ? progress.chosenAgentId : undefined
  const running = progress !== null && chosenAgentId === undefined
  const done = running && completedAgentIds.length >= agents.length

  return (
    <section className="rounded-lg border border-border bg-bg px-5 py-3" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="hearing-eyebrow">
          {chosenAgentId
            ? 'Question chosen'
            : !running
              ? 'The bench is listening'
              : done
                ? 'Choosing the question'
                : 'The bench is considering'}
        </span>
        <span className="hearing-caption font-display tabular-nums">
          {completedAgentIds.length} of {agents.length} completed
        </span>
      </div>

      {/* A bar rather than a number alone: at a glance across the room, five
          chips all reading "Waiting" look identical to five reading
          "Completed". */}
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-rail">
        <div
          className="h-full rounded-full bg-purple-600 transition-[width] duration-500 ease-out"
          style={{ width: `${(completedAgentIds.length / agents.length) * 100}%` }}
        />
      </div>

      <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {agents.map((agent) => {
          const order = completedAgentIds.indexOf(agent.id)
          const state = chipState(agent.id, chosenAgentId, order)
          return (
            <li
              key={agent.id}
              data-state={state}
              data-completion-order={order >= 0 ? order + 1 : undefined}
              className="
                flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors
                border-border bg-bg
                data-[state=waiting]:border-dashed
                data-[state=completed]:border-success/40 data-[state=completed]:bg-success/5
                data-[state=chosen]:border-ink data-[state=chosen]:bg-ink
              "
            >
              <StateGlyph state={state} />
              <span className="min-w-0 flex-1">
                <span
                  data-state={state}
                  className="hearing-label block truncate data-[state=chosen]:text-bg"
                >
                  {agent.name}
                </span>
                <span
                  data-state={state}
                  className="hearing-caption block data-[state=chosen]:text-bg/80"
                >
                  {STATE_LABEL[state]}
                </span>
              </span>
            </li>
          )
        })}
      </ol>

      {done ? (
        <p className="hearing-caption mt-3">
          Every judge has answered. The bench is picking which question to ask.
        </p>
      ) : null}
    </section>
  )
}

const STATE_LABEL: Record<ChipState, string> = {
  waiting: 'Waiting',
  completed: 'Completed',
  chosen: 'Chosen',
}

/**
 * The state, at a size you can read without leaning in. The previous dot was
 * 6px and animated so faintly that a live bench looked like a static list.
 */
function StateGlyph({ state }: { state: ChipState }) {
  if (state === 'completed') {
    return (
      <span
        aria-hidden="true"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"
      >
        <CheckIcon size={12} />
      </span>
    )
  }
  if (state === 'chosen') {
    return (
      <span
        aria-hidden="true"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-bg/20 text-bg"
      >
        <CheckIcon size={12} />
      </span>
    )
  }
  return (
    <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-purple-300" />
    </span>
  )
}

function chipState(
  agentId: string,
  chosenAgentId: string | undefined,
  completionOrder: number,
): ChipState {
  if (chosenAgentId === agentId) return 'chosen'
  return completionOrder >= 0 ? 'completed' : 'waiting'
}
