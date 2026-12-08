import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'
import type { PanelAgent } from '../types'

const MAX_PANEL_INSTRUCTIONS = 4_000
const MAX_AGENT_EXTRA_PROMPT = 2_000
const MAX_AGENT_DESCRIPTION = 1_000
const MAX_AGENT_LIST_ITEMS = 12
const MAX_AGENT_LIST_ITEM = 240

/** The parts of a judge's prompt the setup form lets counsel rewrite. */
export type EditableAgentField = 'description' | 'triggers' | 'example_questions' | 'extra_prompt'

export function usePanelAgentCatalog() {
  return useQuery({
    queryKey: ['agents'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/agents')
      if (error || !data) throw new Error('Could not load bench panel agents')
      return data
    },
    staleTime: 60_000,
  })
}

export function buildDefaultPanel(
  agents: PanelAgent[],
  defaultPanelIds: readonly string[],
): PanelAgent[] {
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  return defaultPanelIds.flatMap((id) => {
    const agent = byId.get(id)
    return agent ? [clonePanelAgent(agent)] : []
  })
}

export function clonePanelAgent(agent: PanelAgent): PanelAgent {
  return {
    ...agent,
    triggers: [...agent.triggers],
    example_questions: [...agent.example_questions],
  }
}

/**
 * Apply one edit to one judge.
 *
 * The list fields arrive as textarea content, one item per line. Blank lines
 * are dropped so a trailing newline while typing does not send an empty
 * trigger to the panel.
 */
export function updatePanelAgentField(
  agents: PanelAgent[],
  agentId: string,
  field: EditableAgentField,
  value: string,
): PanelAgent[] {
  return agents.map((agent) => {
    if (agent.id !== agentId) return agent
    if (field === 'description') {
      return { ...agent, description: value.slice(0, MAX_AGENT_DESCRIPTION) }
    }
    if (field === 'extra_prompt') {
      return { ...agent, extra_prompt: value.slice(0, MAX_AGENT_EXTRA_PROMPT) }
    }
    return { ...agent, [field]: parseAgentList(value) }
  })
}

export function parseAgentList(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim().slice(0, MAX_AGENT_LIST_ITEM))
    .filter((line) => line.length > 0)
    .slice(0, MAX_AGENT_LIST_ITEMS)
}

/** True when this judge still matches what the catalog shipped. */
export function isPanelAgentDefault(agent: PanelAgent, base: PanelAgent | undefined): boolean {
  if (!base) return true
  return (
    agent.description === base.description &&
    agent.extra_prompt === base.extra_prompt &&
    agent.triggers.join('\n') === base.triggers.join('\n') &&
    agent.example_questions.join('\n') === base.example_questions.join('\n')
  )
}

export function clampPanelInstructions(value: string): string {
  return value.slice(0, MAX_PANEL_INSTRUCTIONS)
}

export {
  MAX_AGENT_DESCRIPTION,
  MAX_AGENT_EXTRA_PROMPT,
  MAX_AGENT_LIST_ITEMS,
  MAX_PANEL_INSTRUCTIONS,
}
