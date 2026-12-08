import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../api/client', () => ({
  apiBaseUrl: 'http://test',
  apiClient: {
    GET: vi.fn(),
    POST: vi.fn(),
    PATCH: vi.fn(),
    DELETE: vi.fn(),
  },
}))

import { apiClient } from '../../api/client'
import { resetAuthPhaseForTests, setAccessToken } from '../../lib/auth-token'
import { getAudioPlaybackQueue } from '../../lib/audio'
import { useHistoryStore } from '../../stores/historyStore'
import { evaluationFrame } from './data/evaluationFixture'
import { parseHearingEvaluation } from './evaluation'
import {
  persistHearingContent,
  restoreHearingContent,
  useHearingSessionStore,
  type HearingDocumentResult,
  type HearingSession,
} from './hooks/useHearingSession'
import { freshAttemptFrom, nextAttemptTitle, retryAvailability, retryHearing } from './retryHearing'

const mockedApi = vi.mocked(apiClient)

function brief(overrides: Partial<HearingDocumentResult> = {}): HearingDocumentResult {
  return {
    filename: 'appellant.pdf',
    pages: 12,
    model: 'prebuilt-read',
    extractedText: 'I. THE STOP WAS UNLAWFUL. The officer had no reasonable suspicion.',
    suggestedTitle: 'State v. Okafor',
    modelOutput: 'The appellant argues the stop was unlawful.',
    structuredBrief: null,
    ...overrides,
  }
}

const TOPIC_SETS = {
  case_summary: 'Whether the stop was lawful.',
  key_legal_issues: ['Reasonable suspicion'],
  predictions: [{ lens: 'doctrinal', topics: [{ title: 'Reasonable suspicion' }] }],
}

/** A hearing that has been argued, questioned, scored, and ended. */
function arguedSession(overrides: Partial<HearingSession> = {}): HearingSession {
  return {
    id: 'h1',
    title: 'State v. Okafor',
    judgeNote: 'Press counsel on the standard of review.',
    panelAgents: [
      {
        id: 'hypothetical_agent',
        name: 'Hypothetical',
        color: '#2563EB',
        description: 'Tests edge cases.',
        triggers: ['unsupported rule'],
        example_questions: ['What if the facts were different?'],
        extra_prompt: 'Ask only about the record.',
      },
    ],
    status: 'ready',
    statusMessage: 'The bench is ready for argument',
    benchProgress: {
      kind: 'chosen',
      completedAgentIds: ['hypothetical_agent'],
      chosenAgentId: 'hypothetical_agent',
    },
    plaintiff: brief(),
    defense: brief({ filename: 'appellee.pdf', extractedText: 'I. THE STOP WAS LAWFUL.' }),
    agenda: [
      { id: '1', label: 'Reasonable suspicion', status: 'active' },
      { id: '2', label: 'Remedy', status: 'pending' },
    ],
    transcript: [
      {
        id: 't1',
        speaker: 'judge',
        role: 'Presiding judge',
        time: '10:00',
        text: 'We will hear argument.',
      },
      {
        id: 't2',
        speaker: 'plaintiff',
        role: 'Counsel (you)',
        time: '10:01',
        text: 'May it please the Court.',
      },
      {
        id: 't3',
        speaker: 'judge',
        role: 'Hypothetical',
        time: '10:02',
        text: 'What is your limiting principle?',
      },
    ],
    scores: [{ id: 'clarity', label: 'Clarity', value: 70, delta: 5, hint: 'Clear opening.' }],
    decorum: { counselTurns: 1, questionsAnswered: 0, honorificUses: 1, items: [] },
    court: 'us_supreme_court',
    ended: true,
    evaluation: parseHearingEvaluation(evaluationFrame),
    evaluationState: { kind: 'done' },
    caseSummary: 'Whether the stop was lawful.',
    legalIssues: ['Reasonable suspicion'],
    azureServices: null,
    sessionLength: '15min',
    questioningMode: 'full_accuracy',
    showDeliberation: true,
    courtMode: 'appellate_oral',
    userRole: 'appellee',
    interruptionDelaySec: 4,
    openingBlockSec: 90,
    judgeSettings: { question_frequency: ['silent'] },
    kernelBackend: true,
    judgeFace: 'judge-3',
    benchVoice: 'measured',
    transcriber: 'elevenlabs',
    speechTerms: ['Okafor'],
    predictedTopicSets: TOPIC_SETS,
    pipeline: { stages: [], mctsNodes: [], collapsed: true },
    includeBriefAnalysis: true,
    reviewOnly: true,
    ...overrides,
  }
}

describe('freshAttemptFrom', () => {
  it('carries everything counsel set up into the new attempt', () => {
    const source = arguedSession()

    const fresh = freshAttemptFrom(source, 'h2', 'State v. Okafor (attempt 2)')

    expect(fresh.id).toBe('h2')
    expect(fresh.title).toBe('State v. Okafor (attempt 2)')
    expect(fresh.plaintiff).toEqual(source.plaintiff)
    expect(fresh.defense).toEqual(source.defense)
    expect(fresh.agenda).toEqual(source.agenda)
    expect(fresh.predictedTopicSets).toEqual(TOPIC_SETS)
    expect(fresh.caseSummary).toBe(source.caseSummary)
    expect(fresh.legalIssues).toEqual(source.legalIssues)
    expect(fresh.userRole).toBe('appellee')
    expect(fresh.sessionLength).toBe('15min')
    expect(fresh.openingBlockSec).toBe(90)
    expect(fresh.interruptionDelaySec).toBe(4)
    expect(fresh.judgeSettings).toEqual({ question_frequency: ['silent'] })
    expect(fresh.judgeNote).toBe(source.judgeNote)
    expect(fresh.panelAgents).toEqual(source.panelAgents)
    expect(fresh.court).toBe('us_supreme_court')
    expect(fresh.questioningMode).toBe('full_accuracy')
    expect(fresh.showDeliberation).toBe(true)
    expect(fresh.kernelBackend).toBe(true)
    expect(fresh.judgeFace).toBe('judge-3')
    expect(fresh.benchVoice).toBe('measured')
    expect(fresh.transcriber).toBe('elevenlabs')
    expect(fresh.speechTerms).toEqual(['Okafor'])
    expect(fresh.includeBriefAnalysis).toBe(true)
  })

  it('leaves behind everything the earlier attempt produced', () => {
    const fresh = freshAttemptFrom(arguedSession(), 'h2', 'State v. Okafor (attempt 2)')

    expect(fresh.transcript).toEqual([])
    expect(fresh.scores).toEqual([])
    expect(fresh.decorum).toBeUndefined()
    expect(fresh.benchProgress).toBeUndefined()
    expect(fresh.ended).toBeUndefined()
    expect(fresh.evaluation).toBeUndefined()
    expect(fresh.evaluationState).toBeUndefined()
    // A reopened attempt is read-only; its copy must be able to go live.
    expect(fresh.reviewOnly).toBeUndefined()
    expect(fresh.status).toBe('ready')
    expect(fresh.statusMessage).toBe('The bench is ready for argument')
  })
})

describe('nextAttemptTitle', () => {
  it('numbers the first retry as attempt 2', () => {
    expect(nextAttemptTitle('State v. Okafor', ['State v. Okafor'])).toBe(
      'State v. Okafor (attempt 2)',
    )
  })

  it('counts past the highest attempt already listed, whichever one is retried', () => {
    const listed = ['State v. Okafor', 'State v. Okafor (attempt 2)', 'Another matter (attempt 7)']

    expect(nextAttemptTitle('State v. Okafor', listed)).toBe('State v. Okafor (attempt 3)')
    expect(nextAttemptTitle('State v. Okafor (attempt 2)', listed)).toBe(
      'State v. Okafor (attempt 3)',
    )
  })

  it('stays within the 200 characters the session API accepts', () => {
    expect(nextAttemptTitle('x'.repeat(200), []).length).toBeLessThanOrEqual(200)
  })
})

describe('retryAvailability', () => {
  it('allows a hearing that still holds its briefs and agenda', () => {
    expect(retryAvailability(arguedSession())).toEqual({ kind: 'available' })
  })

  it('refuses a hearing saved without its briefs, and says what to do instead', () => {
    const savedBeforeRetries = arguedSession({
      plaintiff: brief({ extractedText: '' }),
      predictedTopicSets: null,
    })

    const availability = retryAvailability(savedBeforeRetries)

    expect(availability.kind).toBe('unavailable')
    expect(availability).toMatchObject({ reason: expect.stringContaining('Start a new hearing') })
  })

  it('refuses a hearing that is still being set up', () => {
    expect(retryAvailability(arguedSession({ status: 'preparing' })).kind).toBe('unavailable')
    expect(retryAvailability(undefined).kind).toBe('unavailable')
  })
})

describe('retryHearing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAccessToken('test-token')
    const ok = { data: undefined, error: undefined, response: new Response() } as never
    mockedApi.POST.mockResolvedValue(ok)
    mockedApi.PATCH.mockResolvedValue(ok)
    mockedApi.GET.mockResolvedValue(ok)
    useHearingSessionStore.setState({ sessions: {}, deliberations: {} })
    useHistoryStore.setState({
      hydrationStatus: 'ready',
      byMode: {
        hearing: [
          { id: 'h1', title: 'State v. Okafor', bucket: 'today', pinned: false, started: true },
        ],
        research: [],
        'judge-search': [],
        socratic: [],
      },
    })
    useHearingSessionStore.getState().setSession('h1', arguedSession())
  })

  afterEach(() => {
    resetAuthPhaseForTests()
  })

  it('opens a fresh copy and leaves the earlier attempt as it was', () => {
    const before = useHearingSessionStore.getState().sessions['h1']

    const newId = retryHearing('h1')

    expect(newId).not.toBeNull()
    expect(newId).not.toBe('h1')
    const sessions = useHearingSessionStore.getState().sessions
    expect(sessions['h1']).toBe(before)
    expect(sessions['h1']?.transcript).toHaveLength(3)
    expect(sessions['h1']?.evaluation).toBeDefined()
    const fresh = sessions[newId!]
    expect(fresh?.transcript).toEqual([])
    expect(fresh?.evaluation).toBeUndefined()
    expect(fresh?.judgeSettings).toEqual({ question_frequency: ['silent'] })
  })

  it('lists the copy in the sidebar as already started, above the earlier attempt', () => {
    const newId = retryHearing('h1')

    const [first, second] = useHistoryStore.getState().byMode.hearing
    expect(first).toMatchObject({
      id: newId,
      title: 'State v. Okafor (attempt 2)',
      started: true,
    })
    expect(second).toMatchObject({ id: 'h1', title: 'State v. Okafor' })
  })

  it('saves the copy after its row exists, so a reload finds the setup', async () => {
    const newId = retryHearing('h1')!
    type Patch = { params: { path: { session_id: string } }; body: { content?: unknown } }
    // Matched by id: an earlier test's save can land while this one runs.
    const isContentSave = ([, options]: unknown[]) =>
      (options as Patch).params.path.session_id === newId &&
      (options as Patch).body.content !== undefined

    await vi.waitFor(() => expect(mockedApi.PATCH.mock.calls.some(isContentSave)).toBe(true))

    const createIndex = mockedApi.POST.mock.calls.findIndex(
      ([, options]) => (options as { body: { id: string } }).body.id === newId,
    )
    expect(mockedApi.POST.mock.calls[createIndex]![1]).toMatchObject({
      body: { id: newId, mode: 'hearing', title: 'State v. Okafor (attempt 2)' },
    })
    const saveIndex = mockedApi.PATCH.mock.calls.findIndex(isContentSave)
    expect(mockedApi.PATCH.mock.invocationCallOrder[saveIndex]!).toBeGreaterThan(
      mockedApi.POST.mock.invocationCallOrder[createIndex]!,
    )
    const content = (mockedApi.PATCH.mock.calls[saveIndex]![1] as Patch).body.content as Record<
      string,
      unknown
    >
    expect(content.transcript).toEqual([])
    expect(content).not.toHaveProperty('evaluation')
    expect(content.predictedTopicSets).toEqual(TOPIC_SETS)
    expect((content.plaintiff as HearingDocumentResult).extractedText).toContain(
      'THE STOP WAS UNLAWFUL',
    )
  })

  it('cuts off bench audio still playing from the earlier attempt', () => {
    const stop = vi.spyOn(getAudioPlaybackQueue(), 'stop')

    retryHearing('h1')

    expect(stop).toHaveBeenCalled()
  })

  it('does nothing when the hearing cannot be retried', () => {
    useHearingSessionStore.getState().setSession('h1', arguedSession({ predictedTopicSets: null }))

    expect(retryHearing('h1')).toBeNull()
    expect(useHistoryStore.getState().byMode.hearing).toHaveLength(1)
    expect(mockedApi.POST).not.toHaveBeenCalled()
  })
})

describe('a hearing saved and reopened', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAccessToken('test-token')
    const ok = { data: undefined, error: undefined, response: new Response() } as never
    mockedApi.PATCH.mockResolvedValue(ok)
    useHearingSessionStore.setState({ sessions: {}, deliberations: {} })
  })

  afterEach(() => {
    resetAuthPhaseForTests()
  })

  async function saveAndReopen(session: HearingSession, force = false) {
    useHearingSessionStore.getState().setSession(session.id, session)
    await persistHearingContent(session.id, { force })
    const [, options] = mockedApi.PATCH.mock.calls[0]!
    const content = (options as { body: { content: Record<string, unknown> } }).body.content
    useHearingSessionStore.setState({ sessions: {} })
    mockedApi.GET.mockResolvedValue({
      data: {
        id: session.id,
        mode: 'hearing',
        title: session.title,
        createdAt: new Date().toISOString(),
        pinned: false,
        started: true,
        query: null,
        content,
      },
      error: undefined,
      response: new Response(),
    } as never)
    await restoreHearingContent(session.id)
    return useHearingSessionStore.getState().sessions[session.id]
  }

  it('can be retried, because the briefs and agenda are saved with it', async () => {
    const reopened = await saveAndReopen(arguedSession({ reviewOnly: undefined }))

    expect(reopened?.plaintiff?.extractedText).toContain('THE STOP WAS UNLAWFUL')
    expect(reopened?.predictedTopicSets).toEqual(TOPIC_SETS)
    // The voice counsel opted in to is part of the setup a retry repeats.
    expect(reopened?.benchVoice).toBe('measured')
    // So is the transcriber, which is saved with the hearing.
    expect(reopened?.transcriber).toBe('elevenlabs')
    expect(retryAvailability(reopened)).toEqual({ kind: 'available' })
  })

  it('stays read-only itself, so the saved attempt is never argued over', async () => {
    const reopened = await saveAndReopen(arguedSession({ reviewOnly: undefined }))

    expect(reopened?.reviewOnly).toBe(true)
  })

  it('goes live when it is a retry nobody has argued yet', async () => {
    const copy = freshAttemptFrom(arguedSession(), 'h2', 'State v. Okafor (attempt 2)')

    const reopened = await saveAndReopen(copy, true)

    expect(reopened?.reviewOnly).toBe(false)
    expect(reopened?.statusMessage).toBe('The bench is ready for argument')
    expect(reopened?.transcript).toEqual([])
  })

  it('still goes live when only the presiding judge has opened', async () => {
    const copy = freshAttemptFrom(arguedSession(), 'h2', 'State v. Okafor (attempt 2)')
    const opening = {
      id: 'o1',
      speaker: 'judge' as const,
      role: 'Presiding judge',
      time: '10:00',
      text: 'We will hear argument.',
    }

    const reopened = await saveAndReopen({ ...copy, transcript: [opening] })

    expect(reopened?.reviewOnly).toBe(false)
    // Kept, so the reconnect can tell the bench its opening was already given.
    expect(reopened?.transcript).toEqual([opening])
  })

  it('gives up the briefs before it gives up a turn of the transcript', async () => {
    // Close to the per-brief cap, so two briefs and this transcript cannot both fit.
    const longBrief = brief({ extractedText: 'word '.repeat(40_000) })
    const transcript = Array.from({ length: 300 }, (_, index) => ({
      id: `turn-${index}`,
      speaker: 'plaintiff' as const,
      role: 'Counsel (you)',
      time: '10:00',
      text: `${index} ${'argument '.repeat(170)}`,
    }))

    const reopened = await saveAndReopen(
      arguedSession({
        plaintiff: longBrief,
        defense: longBrief,
        transcript,
        reviewOnly: undefined,
      }),
    )

    expect(reopened?.transcript).toHaveLength(300)
    expect(reopened?.plaintiff?.extractedText).toBe('')
    expect(reopened?.predictedTopicSets).toBeNull()
    expect(retryAvailability(reopened).kind).toBe('unavailable')
  })
})
