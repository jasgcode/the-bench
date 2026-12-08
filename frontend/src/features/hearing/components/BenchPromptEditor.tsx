import { useId, useState } from 'react'
import type { PanelAgent } from '../types'
import {
  isPanelAgentDefault,
  MAX_PANEL_INSTRUCTIONS,
  type EditableAgentField,
} from '../hooks/usePanelAgents'
import { DisclosureIcon } from '../../../components/shared/icons'
import { BenchSettings, type BenchSettingsProps } from './BenchSettings'
import { SetupStepHeader } from './SetupStepHeader'

interface BenchPromptEditorProps {
  panelInstructions: string
  onPanelInstructionsChange: (value: string) => void
  agents: PanelAgent[]
  onAgentFieldChange: (agentId: string, field: EditableAgentField, value: string) => void
  onAgentReset?: (agentId: string) => void
  /** The catalog defaults, used to tell an edited judge from an untouched one. */
  baseAgents?: PanelAgent[]
  isLoading?: boolean
  errorMessage?: string | null
  /**
   * The structured bench settings. Absent while the catalog loads or if it
   * could not be loaded; the free-text box below works either way.
   */
  benchSettings?: BenchSettingsProps | null
}

export function BenchPromptEditor({
  panelInstructions,
  onPanelInstructionsChange,
  agents,
  onAgentFieldChange,
  onAgentReset,
  baseAgents = [],
  isLoading = false,
  errorMessage = null,
  benchSettings = null,
}: BenchPromptEditorProps) {
  const instructionsId = useId()
  const advancedId = useId()
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(() => agents[0]?.id ?? null)
  // Per-judge prompts are an advanced surface: the alpha's supported path is the
  // panel instructions box above, which every hearing uses. Opened by default
  // only when a restored session already carries overrides, so reloading a
  // customised hearing does not hide the customisation.
  const baseById = new Map(baseAgents.map((agent) => [agent.id, agent]))
  const overrideCount = agents.filter(
    (agent) => !isPanelAgentDefault(agent, baseById.get(agent.id)),
  ).length
  const [advancedOpen, setAdvancedOpen] = useState(() => overrideCount > 0)

  return (
    <section className="flex flex-col gap-4" aria-labelledby={instructionsId}>
      <SetupStepHeader
        step="3"
        title="Seat the bench"
        titleId={instructionsId}
        summary={`${agents.length} seated`}
        description="Optional. Choose how the bench behaves, then add anything else in your own words."
      />

      {benchSettings ? <BenchSettings {...benchSettings} /> : null}

      <div className="overflow-hidden rounded-lg border border-ink/20 bg-bg shadow-sm">
        <div className="flex items-center justify-between border-b border-ink/10 bg-rail/40 px-4 py-2.5">
          <span className="hearing-eyebrow">Panel instructions</span>
          <span className="hearing-caption font-mono tabular-nums">
            {panelInstructions.length}/{MAX_PANEL_INSTRUCTIONS}
          </span>
        </div>
        <textarea
          value={panelInstructions}
          onChange={(event) =>
            onPanelInstructionsChange(event.target.value.slice(0, MAX_PANEL_INSTRUCTIONS))
          }
          rows={3}
          placeholder="Temperament, doctrinal focus, anything counsel should expect."
          className="
            hearing-input w-full resize-none border-2 border-transparent bg-transparent px-4 py-3
            focus:border-purple-700 focus-visible:border-purple-700
          "
        />

        {/* Says what the box does, in the two places it does it. Counsel was
            being asked to write instructions for a mechanism nothing on the
            page described. */}
        <p className="hearing-caption border-t border-ink/10 px-4 py-2.5">
          Every judge reads this before writing a question. It is also the first thing the bench
          checks when it picks which of the five questions to ask. Leave it empty and each judge
          uses its own prompt alone.
        </p>

        {panelInstructions.trim().length > 0 && (
          <div className="flex items-center border-t border-ink/10 px-4 py-2.5">
            <button
              type="button"
              onClick={() => onPanelInstructionsChange('')}
              className="hearing-caption ml-auto text-purple-700 hover:text-purple-600"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-ink/20 bg-bg shadow-sm">
        <button
          type="button"
          aria-expanded={advancedOpen}
          aria-controls={advancedId}
          onClick={() => setAdvancedOpen((value) => !value)}
          className="
            flex w-full items-center gap-3 border-b border-ink/10 bg-rail/40 px-4 py-2.5 text-left
            transition-colors hover:bg-rail/60
          "
        >
          <span className="hearing-eyebrow flex-1">Advanced · per-judge prompts</span>
          <span className="hearing-caption">
            {overrideCount > 0
              ? `${overrideCount} of ${agents.length} customised`
              : 'Panel defaults'}
          </span>
          <span
            data-open={advancedOpen ? 'true' : 'false'}
            className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
          >
            <DisclosureIcon />
          </span>
        </button>

        {!advancedOpen ? null : isLoading ? (
          <div className="hearing-body-secondary px-4 py-6 text-muted">Loading bench panel…</div>
        ) : errorMessage ? (
          <div className="hearing-body-secondary px-4 py-6 text-danger">{errorMessage}</div>
        ) : agents.length === 0 ? (
          <div className="hearing-body-secondary px-4 py-6 text-muted">
            No panel agents are available yet. Add panel instructions above to continue.
          </div>
        ) : (
          <ul className="divide-y divide-ink/10">
            {agents.map((agent) => {
              const expanded = expandedAgentId === agent.id
              const extraPromptId = `agent-extra-${agent.id}`
              return (
                <li key={agent.id} className="group">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={extraPromptId}
                    onClick={() => setExpandedAgentId(expanded ? null : agent.id)}
                    className="
                      flex w-full items-center gap-3 px-4 py-3 text-left transition-colors
                      hover:bg-rail/30
                    "
                  >
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-purple-700 ring-1 ring-ink/10"
                      style={agent.color ? { backgroundColor: agent.color } : undefined}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="hearing-label block truncate font-display">
                        {agent.name}
                      </span>
                      <span className="hearing-caption mt-0.5 block truncate">
                        {isPanelAgentDefault(agent, baseById.get(agent.id))
                          ? 'Panel default prompt'
                          : 'Edited'}
                      </span>
                    </span>
                    <span
                      data-open={expanded ? 'true' : 'false'}
                      className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
                    >
                      <DisclosureIcon />
                    </span>
                  </button>
                  {expanded &&
                  onAgentReset &&
                  !isPanelAgentDefault(agent, baseById.get(agent.id)) ? (
                    <div className="flex justify-end border-t border-ink/10 bg-rail/20 px-4 pt-3">
                      <button
                        type="button"
                        onClick={() => onAgentReset(agent.id)}
                        className="hearing-caption font-display uppercase tracking-[0.14em] text-purple-700 hover:text-purple-600"
                      >
                        Reset to default
                      </button>
                    </div>
                  ) : null}

                  {expanded ? (
                    <div
                      id={extraPromptId}
                      className="flex flex-col gap-4 border-t border-ink/10 bg-rail/20 px-4 py-3"
                    >
                      <AgentField
                        id={`${extraPromptId}-personality`}
                        label="Personality"
                        hint="A sentence or two. This is the only description the judge gets of itself."
                        value={agent.description}
                        rows={3}
                        placeholder="Impatient with unpreserved arguments, slow to accept a concession."
                        onChange={(value) => onAgentFieldChange(agent.id, 'description', value)}
                      />
                      <AgentField
                        id={`${extraPromptId}-triggers`}
                        label="Interrupts on"
                        hint="The judge must interrupt when it hears one of these. One per line."
                        value={agent.triggers.join('\n')}
                        rows={3}
                        placeholder="unsupported rule&#10;ambiguous term"
                        onChange={(value) => onAgentFieldChange(agent.id, 'triggers', value)}
                      />
                      <AgentField
                        id={`${extraPromptId}-examples`}
                        label="Example questions"
                        hint="The judge copies the style of these, not the words. One per line."
                        value={agent.example_questions.join('\n')}
                        rows={3}
                        placeholder="Counsel, what is your best case for that?"
                        onChange={(value) =>
                          onAgentFieldChange(agent.id, 'example_questions', value)
                        }
                      />
                      <AgentField
                        id={`${extraPromptId}-extra`}
                        label="Additional instructions"
                        hint="Anything the three fields above do not cover."
                        value={agent.extra_prompt}
                        rows={3}
                        placeholder="Cite the record line when you press on a fact."
                        onChange={(value) => onAgentFieldChange(agent.id, 'extra_prompt', value)}
                      />
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}

function AgentField({
  id,
  label,
  hint,
  value,
  rows,
  placeholder,
  onChange,
}: {
  id: string
  label: string
  hint: string
  value: string
  rows: number
  placeholder: string
  onChange: (value: string) => void
}) {
  return (
    <div>
      <label htmlFor={id} className="hearing-eyebrow block">
        {label}
      </label>
      <p className="hearing-caption mt-0.5">{hint}</p>
      <textarea
        id={id}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="
          hearing-input mt-2 w-full resize-y rounded-md border-2 border-field-border bg-bg px-3 py-2.5
          focus:border-purple-700 focus-visible:border-purple-700
        "
      />
    </div>
  )
}
