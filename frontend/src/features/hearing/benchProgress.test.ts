import { describe, expect, it } from 'vitest'

import { chooseBenchAgent, completeBenchAgent, startBenchRound } from './benchProgress'

describe('bench progress', () => {
  it('records completions once in the exact order their events arrive', () => {
    const started = startBenchRound()
    const secondCompleted = completeBenchAgent(
      completeBenchAgent(started, 'precedent'),
      'clarification',
    )

    expect(completeBenchAgent(secondCompleted, 'precedent')).toEqual({
      kind: 'evaluating',
      completedAgentIds: ['precedent', 'clarification'],
    })
  })

  it('represents a chosen question as a distinct terminal round state', () => {
    const completed = completeBenchAgent(startBenchRound(), 'precedent')

    expect(chooseBenchAgent(completed, 'precedent')).toEqual({
      kind: 'chosen',
      completedAgentIds: ['precedent'],
      chosenAgentId: 'precedent',
    })
  })
})
