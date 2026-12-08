import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../api/client', () => ({
  apiBaseUrl: 'http://test',
  apiClient: {
    GET: vi.fn(),
    POST: vi.fn(),
    PATCH: vi.fn(),
    DELETE: vi.fn(),
  },
}))

import { apiClient } from '../../../api/client'
import { resetAuthPhaseForTests, setAccessToken } from '../../../lib/auth-token'
import type { HearingSession } from './useHearingSession'
import { persistHearingContent, useHearingSessionStore } from './useHearingSession'
import type { Turn } from '../types'

const mockedApi = vi.mocked(apiClient)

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

function makeTurn(index: number): Turn {
  return {
    id: `turn-${index}`,
    speaker: index % 3 === 0 ? 'plaintiff' : index % 3 === 1 ? 'judge' : 'defense',
    role: 'Counsel',
    time: `${Math.floor(index / 60)}:${String(index % 60).padStart(2, '0')}`,
    text: `Argument point ${index}: ${'counsel submits '.repeat(20)}`,
  }
}

describe('hearing session store under stress', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useHearingSessionStore.setState({ sessions: {}, deliberations: {} })
    mockedApi.PATCH.mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(),
    } as never)
  })

  it('survives interleaved score patches during a transcript flood', () => {
    const store = useHearingSessionStore.getState()
    store.setSession('h1', makeSession())
    const total = 2_000

    for (let index = 0; index < total; index += 1) {
      store.appendTranscriptTurn('h1', makeTurn(index))
      if (index % 10 === 0) {
        store.patchSession('h1', {
          scores: [{ id: 's1', label: 'Persuasion', value: index / total, delta: 0.01, hint: '' }],
        })
      }
    }

    const session = useHearingSessionStore.getState().sessions.h1
    expect(session?.transcript).toHaveLength(total)
    expect(session?.scores).toHaveLength(1)
    expect(session?.scores[0]?.value).toBeCloseTo((total - 1 - ((total - 1) % 10)) / total)
    // A score patch must not clobber the transcript or vice versa.
    expect(session?.title).toBe('Smith v. Aurora')
    expect(session?.transcript[total - 1]?.id).toBe(`turn-${total - 1}`)
  })

  it('keeps transcripts isolated across simultaneous hearings', () => {
    const store = useHearingSessionStore.getState()
    store.setSession('h1', makeSession())
    store.setSession('h2', makeSession({ id: 'h2' }))
    store.setSession('h3', makeSession({ id: 'h3' }))
    const perSession = 1_000

    for (let index = 0; index < perSession; index += 1) {
      store.appendTranscriptTurn('h1', makeTurn(index))
      store.appendTranscriptTurn('h2', makeTurn(index + 10_000))
      store.appendTranscriptTurn('h3', makeTurn(index + 20_000))
    }

    const sessions = useHearingSessionStore.getState().sessions
    expect(sessions.h1?.transcript).toHaveLength(perSession)
    expect(sessions.h2?.transcript).toHaveLength(perSession)
    expect(sessions.h3?.transcript).toHaveLength(perSession)
    expect(sessions.h1?.transcript[0]?.id).toBe('turn-0')
    expect(sessions.h2?.transcript[0]?.id).toBe('turn-10000')
    expect(sessions.h3?.transcript.at(-1)?.id).toBe('turn-20999')
  })

  it('keeps every autosave snapshot within the 800 KiB budget as the transcript grows', async () => {
    setAccessToken('test-token')
    try {
      const store = useHearingSessionStore.getState()
      store.setSession('h1', makeSession())
      const waves = 10
      const perWave = 1_000

      for (let wave = 0; wave < waves; wave += 1) {
        for (let index = 0; index < perWave; index += 1) {
          store.appendTranscriptTurn('h1', makeTurn(wave * perWave + index))
        }
        await persistHearingContent('h1')
        const call = mockedApi.PATCH.mock.calls[wave]
        expect(call).toBeDefined()
        const [, options] = call!
        const content = (options as { body: { content: Record<string, unknown> } }).body.content
        const bytes = new TextEncoder().encode(JSON.stringify(content)).byteLength
        // Hard server-side ceiling: 1 MiB; the snapshot budget is 800 KiB.
        expect(bytes).toBeLessThanOrEqual(800 * 1024)
        // The newest turn is always part of the snapshot, even when old ones
        // were tail-dropped to fit.
        const savedTurns = content.transcript as Array<{ id: string }>
        expect(savedTurns.at(-1)?.id).toBe(`turn-${(wave + 1) * perWave - 1}`)
        expect(savedTurns.length).toBeGreaterThan(0)
      }
    } finally {
      resetAuthPhaseForTests()
    }
  })
})
