import type { components } from '../../api/types'

type Usage = components['schemas']['UsageResponse']

interface UsageMeterProps {
  usage: Usage
}

// Students see these, not the quota keys. Unknown keys fall back to the key itself.
const ACTION_LABELS: Record<string, string> = {
  hearing: 'Hearings',
  documents: 'Briefs read',
  socratic: 'Socratic turns',
  timeline: 'Agendas',
  'opposing-brief': 'Drafted briefs',
  evaluation: 'Evaluations',
}

export function UsageMeter({ usage }: UsageMeterProps) {
  // The separator lives here rather than on the caller's wrapper: only this
  // component knows whether there is anything to separate. A wrapper that
  // draws a rule and then renders nothing stacks its border against the
  // account card's, which reads as a double line.
  if (usage.unlimited || usage.counters.length === 0) return null

  return (
    <div className="flex flex-col gap-2 border-t border-border px-3 pt-3 text-[11.5px]">
      {usage.counters.map((counter) => {
        const exhausted = counter.used >= counter.limit
        return (
          <div key={counter.action} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-muted">
                {ACTION_LABELS[counter.action] ?? counter.action.replace(/[-_]/g, ' ')}
              </span>
              <span className={exhausted ? 'text-danger' : 'text-muted'}>
                {counter.used} / {counter.limit}
              </span>
            </div>
            <progress
              aria-label={`${counter.action} usage`}
              aria-valuenow={counter.used}
              max={counter.limit}
              value={counter.used}
              className="h-1 w-full overflow-hidden rounded-full accent-purple-600"
            />
          </div>
        )
      })}
    </div>
  )
}
