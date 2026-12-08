import { Markdown } from '../../../components/shared/Markdown'
import { cleanBody } from '../utils'

interface ModelOutputProps {
  body: string
  reasoning?: string
  model?: string
}

/**
 * Renders a model's analysis as clean markdown, with its chain-of-thought tucked
 * behind a default-collapsed disclosure (omitted entirely for non-reasoning models).
 */
export function ModelOutput({ body, reasoning, model }: ModelOutputProps) {
  const cleaned = cleanBody(body)
  const hasReasoning = Boolean(reasoning && reasoning.trim())

  return (
    <div className="flex flex-col gap-2">
      <Markdown>{cleaned}</Markdown>

      {hasReasoning && (
        <details className="group/reason rounded-md border border-border bg-rail/40">
          <summary className="hearing-eyebrow cursor-pointer list-none px-3 py-2 transition-colors hover:text-ink">
            <span className="inline-flex items-center gap-1.5">
              <svg
                aria-hidden
                width="10"
                height="10"
                viewBox="0 0 10 10"
                className="transition-transform group-open/reason:rotate-90"
              >
                <path
                  d="M3 1.5 6.5 5 3 8.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Model reasoning{model ? ` · ${model}` : ''}
            </span>
          </summary>
          <div className="border-t border-border px-3 py-2">
            <Markdown className="opacity-80">{cleanBody(reasoning ?? '')}</Markdown>
          </div>
        </details>
      )}
    </div>
  )
}
