import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
import {
  documentContentType,
  persistHearingContent,
  restoreHearingContent,
  streamProjectedTimeline,
  useHearingSessionStore,
  validateBriefFile,
} from './useHearingSession'
import { websocketUrl } from './useHearingLiveLoop'
import { evaluationFrame } from '../data/evaluationFixture'
import { parseHearingEvaluation } from '../evaluation'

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
    agenda: [{ id: '1', label: 'Standing', status: 'active' }],
    transcript: [
      { id: 't1', speaker: 'plaintiff', role: 'Plaintiff counsel', time: '00:01', text: 'Hello' },
    ],
    scores: [{ id: 's1', label: 'Persuasion', value: 0.8, delta: 0.1, hint: 'good' }],
    caseSummary: 'A summary',
    legalIssues: ['standing'],
    azureServices: null,
    sessionLength: '30m',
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

describe('hearing content persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // A token is present so waitForAccessToken resolves immediately (the
    // reload race is covered by auth-token.test.ts).
    setAccessToken('test-token')
    useHearingSessionStore.setState({ sessions: {} })
    // These defaults used to live in afterEach, which left the first test in
    // the file running against a bare vi.fn(). It returns undefined, the code
    // destructures `error` off it, and the run logged a persistence failure
    // that had nothing to do with the assertions.
    // openapi-fetch returns a discriminated union; cast empty stubs to the
    // per-route result type (the code under test only reads data/error).
    mockedApi.PATCH.mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(),
    } as never)
    mockedApi.GET.mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(),
    } as never)
  })

  afterEach(() => {
    resetAuthPhaseForTests()
  })

  it('PATCHes a content snapshot at end-of-hearing', async () => {
    useHearingSessionStore.getState().setSession('h1', makeSession())

    await persistHearingContent('h1')

    expect(mockedApi.PATCH).toHaveBeenCalledTimes(1)
    const [path, options] = mockedApi.PATCH.mock.calls[0]!
    expect(path).toBe('/api/sessions/{session_id}')
    const content = (options as { body: { content: Record<string, unknown> } }).body.content
    expect(content.transcript).toHaveLength(1)
    expect(content.scores).toHaveLength(1)
    expect(content.agenda).toHaveLength(1)
    expect(content.title).toBe('Smith v. Aurora')
    expect(content.kernelBackend).toBe(false)
  })

  it('saves the courtroom-manner report and restores it for review', async () => {
    const decorum = {
      counselTurns: 4,
      questionsAnswered: 1,
      honorificUses: 2,
      items: [
        {
          id: 'assent',
          title: 'Answering yes or no',
          guidance: 'Say "Yes, Your Honor."',
          status: 'needs_work' as const,
          count: 1,
          detail: '',
          notes: ['Answered “Yeah”.'],
        },
      ],
    }
    useHearingSessionStore.getState().setSession('h1', makeSession({ decorum }))

    await persistHearingContent('h1')

    const [, options] = mockedApi.PATCH.mock.calls[0]!
    const content = (options as { body: { content: Record<string, unknown> } }).body.content
    expect(content.decorum).toEqual(decorum)

    useHearingSessionStore.setState({ sessions: {} })
    mockedApi.GET.mockResolvedValue({
      data: {
        id: 'h1',
        mode: 'hearing',
        title: 'Smith v. Aurora',
        createdAt: new Date().toISOString(),
        pinned: false,
        started: true,
        query: null,
        content,
      },
      error: undefined,
      response: new Response(),
    })
    await restoreHearingContent('h1')
    expect(useHearingSessionStore.getState().sessions['h1']?.decorum).toEqual(decorum)
  })

  it('saves the rubric evaluation and court, and restores them for review', async () => {
    const evaluation = parseHearingEvaluation(evaluationFrame)
    useHearingSessionStore.getState().setSession(
      'h1',
      makeSession({
        court: 'us_supreme_court',
        ended: true,
        evaluation,
        evaluationState: { kind: 'done' },
      }),
    )

    await persistHearingContent('h1')

    const [, options] = mockedApi.PATCH.mock.calls[0]!
    const content = (options as { body: { content: Record<string, unknown> } }).body.content
    expect(content.evaluation).toEqual(evaluation)
    expect(content.court).toBe('us_supreme_court')
    expect(content.ended).toBe(true)
    // Live-only: a reopened hearing is never "running".
    expect(content).not.toHaveProperty('evaluationState')

    useHearingSessionStore.setState({ sessions: {} })
    mockedApi.GET.mockResolvedValue({
      data: {
        id: 'h1',
        mode: 'hearing',
        title: 'Smith v. Aurora',
        createdAt: new Date().toISOString(),
        pinned: false,
        started: true,
        query: null,
        content,
      },
      error: undefined,
      response: new Response(),
    })
    await restoreHearingContent('h1')
    const restored = useHearingSessionStore.getState().sessions['h1']
    expect(restored?.evaluation).toEqual(evaluation)
    expect(restored?.court).toBe('us_supreme_court')
    expect(restored?.evaluationState).toBeUndefined()
  })

  it('says an ended hearing lost its evaluation rather than pretending it is running', async () => {
    useHearingSessionStore.getState().setSession('h1', makeSession({ ended: true }))
    await persistHearingContent('h1')
    const [, options] = mockedApi.PATCH.mock.calls[0]!
    const content = (options as { body: { content: Record<string, unknown> } }).body.content

    useHearingSessionStore.setState({ sessions: {} })
    mockedApi.GET.mockResolvedValue({
      data: {
        id: 'h1',
        mode: 'hearing',
        title: 'Smith v. Aurora',
        createdAt: new Date().toISOString(),
        pinned: false,
        started: true,
        query: null,
        content,
      },
      error: undefined,
      response: new Response(),
    })
    await restoreHearingContent('h1')

    expect(useHearingSessionStore.getState().sessions['h1']?.evaluationState?.kind).toBe(
      'interrupted',
    )
  })

  it('does not PATCH when there is nothing worth restoring', async () => {
    useHearingSessionStore.getState().setSession('h1', makeSession({ transcript: [], scores: [] }))

    await persistHearingContent('h1')

    expect(mockedApi.PATCH).not.toHaveBeenCalled()
  })

  it('compacts persisted content below the server ceiling and keeps newest turns', async () => {
    const transcript = Array.from({ length: 1_500 }, (_, index) => ({
      id: `turn-${index}`,
      speaker: 'plaintiff' as const,
      role: 'Plaintiff counsel',
      time: '00:01',
      text: `${index} ${'argument '.repeat(140)}`,
    }))
    const document = {
      filename: 'brief.pdf',
      pages: 50,
      model: 'prebuilt-read',
      extractedText: 'raw brief '.repeat(100_000),
      suggestedTitle: 'Matter',
      modelOutput: 'analysis '.repeat(10_000),
      structuredBrief: null,
    }
    useHearingSessionStore
      .getState()
      .setSession(
        'h1',
        makeSession({ transcript, plaintiff: document, defense: document, predictedTopicSets: {} }),
      )

    await persistHearingContent('h1')

    const [, options] = mockedApi.PATCH.mock.calls[0]!
    const content = (options as { body: { content: Record<string, unknown> } }).body.content
    expect(new TextEncoder().encode(JSON.stringify(content)).byteLength).toBeLessThan(900_000)
    expect((content.plaintiff as { extractedText: string }).extractedText).toBe('')
    expect(content.predictedTopicSets).toBeNull()
    const savedTurns = content.transcript as Array<{ id: string }>
    expect(savedTurns.at(-1)?.id).toBe('turn-1499')
    expect(savedTurns[0]?.id).not.toBe('turn-0')
    expect(content.snapshotTruncated).toBe(true)
  })

  it('hard-bounds oversized non-transcript snapshot fields', async () => {
    const hugeDocument = {
      filename: '😀'.repeat(100_000),
      pages: 50,
      model: '😀'.repeat(100_000),
      extractedText: 'raw '.repeat(100_000),
      suggestedTitle: '😀'.repeat(100_000),
      modelOutput: '😀'.repeat(100_000),
      structuredBrief: null,
    }
    useHearingSessionStore.getState().setSession(
      'h1',
      makeSession({
        title: '😀'.repeat(100_000),
        caseSummary: 'summary '.repeat(200_000),
        legalIssues: Array.from({ length: 1_000 }, () => '😀'.repeat(2_000)),
        agenda: Array.from({ length: 100 }, (_, index) => ({
          id: `agenda-${index}-${'😀'.repeat(2_000)}`,
          label: '😀'.repeat(500),
          description: '😀'.repeat(2_000),
          status: 'pending' as const,
        })),
        scores: Array.from({ length: 100 }, (_, index) => ({
          id: `score-${index}-${'😀'.repeat(2_000)}`,
          label: '😀'.repeat(2_000),
          value: 1,
          delta: 0,
          hint: '😀'.repeat(2_000),
        })),
        plaintiff: hugeDocument,
        defense: hugeDocument,
        transcript: [
          {
            id: 'newest',
            speaker: 'plaintiff',
            role: 'Plaintiff counsel',
            time: '00:01',
            text: 'Argument',
          },
        ],
      }),
    )

    await persistHearingContent('h1')

    const [, options] = mockedApi.PATCH.mock.calls[0]!
    const content = (options as { body: { content: Record<string, unknown> } }).body.content
    expect(new TextEncoder().encode(JSON.stringify(content)).byteLength).toBeLessThanOrEqual(
      800 * 1024,
    )
    expect((content.caseSummary as string).length).toBeLessThanOrEqual(20_000)
    expect((content.legalIssues as string[]).length).toBeLessThanOrEqual(50)
  })

  it('restores a session into the store from saved content', async () => {
    const saved = makeSession({ statusMessage: 'live' })
    mockedApi.GET.mockResolvedValue({
      data: {
        id: 'h1',
        mode: 'hearing',
        title: 'Smith v. Aurora',
        createdAt: new Date().toISOString(),
        pinned: false,
        started: true,
        query: null,
        content: {
          version: 1,
          title: saved.title,
          status: 'ready',
          agenda: saved.agenda,
          transcript: saved.transcript,
          scores: saved.scores,
          caseSummary: saved.caseSummary,
          legalIssues: saved.legalIssues,
          plaintiff: null,
          defense: null,
          sessionLength: '30m',
          includeBriefAnalysis: true,
          kernelBackend: true,
          judgeFace: 'judge-4',
          speechTerms: ['Okonkwo'],
          predictedTopicSets: null,
        },
      },
      error: undefined,
      response: new Response(),
    })

    const restored = await restoreHearingContent('h1')

    expect(restored).toBe(true)
    const session = useHearingSessionStore.getState().sessions['h1']
    expect(session).toBeDefined()
    expect(session?.transcript).toHaveLength(1)
    expect(session?.scores).toHaveLength(1)
    expect(session?.title).toBe('Smith v. Aurora')
    expect(session?.kernelBackend).toBe(true)
    expect(session?.judgeFace).toBe('judge-4')
    expect(session?.speechTerms).toEqual(['Okonkwo'])
  })

  it('returns false and stores nothing when there is no saved content', async () => {
    const restored = await restoreHearingContent('h1')

    expect(restored).toBe(false)
    expect(useHearingSessionStore.getState().sessions['h1']).toBeUndefined()
  })
})

describe('brief upload safeguards', () => {
  it('infers DOCX content type when the browser omits it', () => {
    const file = new File(['brief'], 'brief.docx', { type: '' })

    expect(documentContentType(file)).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
  })

  it('rejects briefs over 10 MiB before encoding', () => {
    const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'brief.pdf', {
      type: 'application/pdf',
    })

    expect(() => validateBriefFile(file)).toThrow('10 MiB')
  })
})

describe('projected timeline stream failures', () => {
  it('rejects a server-sent error event instead of leaving setup preparing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('data: {"type":"error","detail":"Agenda generation failed"}\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    )

    await expect(
      streamProjectedTimeline(
        {
          appellant_brief: 'Appellant',
          appellee_brief: 'Appellee',
          num_predictions: 1,
          proceeding_type: 'hearing',
        },
        vi.fn(),
      ),
    ).rejects.toThrow('Agenda generation failed')
  })

  it('rejects a stream that closes before its done event', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('data: {"type":"status","phase":"agendas"}\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    )

    await expect(
      streamProjectedTimeline(
        {
          appellant_brief: 'Appellant',
          appellee_brief: 'Appellee',
          num_predictions: 1,
          proceeding_type: 'hearing',
        },
        vi.fn(),
      ),
    ).rejects.toThrow('ended before completion')
  })
})

describe('live hearing websocket authentication', () => {
  it('uses an opaque ticket and never places the WorkOS token in the URL', () => {
    setAccessToken('reusable-workos-jwt')

    const url = websocketUrl('hearing-1', 'single-use-ticket')

    expect(url).toContain('ticket=single-use-ticket')
    expect(url).not.toContain('reusable-workos-jwt')
    expect(url).not.toContain('token=')
  })
})
