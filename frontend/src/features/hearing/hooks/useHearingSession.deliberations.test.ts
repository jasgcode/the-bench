import { beforeEach, describe, expect, it } from 'vitest'
import { useHearingSessionStore, type HearingSession } from './useHearingSession'
import type { AgentQuestionCandidate } from '../types'

function makeSession(overrides: Partial<HearingSession> = {}): HearingSession {
  return {
    id: 'h1',
    title: 'Smith v. Aurora',
    judgeNote: '',
    panelAgents: [],
    status: 'ready',
    statusMessage: 'live',
    plaintiff: null,
    defense: null,
    agenda: [],
    transcript: [],
    scores: [],
    caseSummary: '',
    legalIssues: [],
    azureServices: null,
    sessionLength: '1min',
    questioningMode: 'balanced',
    showDeliberation: false,
    courtMode: 'appellate_oral',
    userRole: 'appellant',
    interruptionDelaySec: 0,
    openingBlockSec: 120,
    kernelBackend: false,
    judgeFace: 'judge-1',
    speechTerms: [],
    predictedTopicSets: null,
    pipeline: { stages: [], mctsNodes: [], collapsed: false },
    includeBriefAnalysis: true,
    ...overrides,
  }
}

function candidate(agentId: string, selected: boolean): AgentQuestionCandidate {
  return {
    agentId,
    agentName: agentId,
    color: '#000000',
    question: `Question from ${agentId}`,
    selected,
  }
}

describe('appendDeliberationCandidate', () => {
  beforeEach(() => {
    useHearingSessionStore.setState({ sessions: {}, deliberations: {} })
  })

  it('groups candidates sharing a batch timestamp into one round', () => {
    const store = useHearingSessionStore.getState()
    store.setSession('h1', makeSession())
    store.appendDeliberationCandidate('h1', candidate('a', true), 'T1')
    store.appendDeliberationCandidate('h1', candidate('b', false), 'T1')

    const rounds = useHearingSessionStore.getState().deliberations.h1 ?? []
    expect(rounds).toHaveLength(1)
    expect(rounds[0]?.candidates.map((c) => c.agentId)).toEqual(['a', 'b'])
  })

  it('starts a new round when the batch timestamp changes', () => {
    const store = useHearingSessionStore.getState()
    store.setSession('h1', makeSession())
    store.appendDeliberationCandidate('h1', candidate('a', true), 'T1')
    store.appendDeliberationCandidate('h1', candidate('b', true), 'T2')

    const rounds = useHearingSessionStore.getState().deliberations.h1 ?? []
    expect(rounds).toHaveLength(2)
    expect(rounds[1]?.timestamp).toBe('T2')
  })

  it('keeps deliberations separate per hearing and caps the round history', () => {
    const store = useHearingSessionStore.getState()
    store.setSession('h1', makeSession())
    store.setSession('h2', makeSession({ id: 'h2' }))

    for (let index = 0; index < 55; index += 1) {
      store.appendDeliberationCandidate('h1', candidate(`a${index}`, true), `T${index}`)
    }
    store.appendDeliberationCandidate('h2', candidate('a', true), 'T1')

    const h1 = useHearingSessionStore.getState().deliberations.h1 ?? []
    const h2 = useHearingSessionStore.getState().deliberations.h2 ?? []
    expect(h1).toHaveLength(50)
    expect(h1[0]?.timestamp).toBe('T5')
    expect(h2).toHaveLength(1)
  })
})
