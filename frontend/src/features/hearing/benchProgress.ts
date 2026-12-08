export type BenchProgress =
  | {
      kind: 'evaluating'
      /** Agent IDs in the exact order their completion events arrived. */
      completedAgentIds: readonly string[]
    }
  | {
      kind: 'chosen'
      /** Agent IDs in the exact order their completion events arrived. */
      completedAgentIds: readonly string[]
      chosenAgentId: string
    }

export function startBenchRound(): BenchProgress {
  return { kind: 'evaluating', completedAgentIds: [] }
}

export function completeBenchAgent(progress: BenchProgress, agentId: string): BenchProgress {
  if (progress.kind === 'chosen' || progress.completedAgentIds.includes(agentId)) return progress
  return {
    kind: 'evaluating',
    completedAgentIds: [...progress.completedAgentIds, agentId],
  }
}

export function chooseBenchAgent(progress: BenchProgress, agentId: string): BenchProgress {
  if (progress.kind === 'chosen' || !progress.completedAgentIds.includes(agentId)) return progress
  return {
    kind: 'chosen',
    completedAgentIds: progress.completedAgentIds,
    chosenAgentId: agentId,
  }
}
