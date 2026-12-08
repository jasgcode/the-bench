import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../../api/client', () => ({
  apiBaseUrl: 'http://test',
  apiClient: {
    GET: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
    POST: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
    PATCH: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
    DELETE: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
  },
}))

import { apiClient } from '../../../api/client'
import { setAccessToken } from '../../../lib/auth-token'
import {
  persistHearingContent,
  prepareHearingSession,
  startHearingSession,
  useHearingSessionStore,
  type StartHearingInput,
} from './useHearingSession'

const mockedApi = vi.mocked(apiClient)

const SERVICES = {
  document_intelligence: { configured: true, detail: '' },
  llm: { configured: true, detail: '' },
  stt: { configured: true, detail: '' },
  tts: { configured: true, detail: '' },
}

const OWN_ANALYSIS = {
  filename: 'mine.pdf',
  content_type: 'application/pdf',
  extracted_text: 'COUNSEL BRIEF TEXT',
  suggested_title: 'Search and Seizure Appeal',
  model_output: 'own analysis',
  model: 'large',
  pages: 12,
  structured_brief: { summary: 'own', parties: ['Appellant'], claims: [], argument_bullets: [] },
}

function draftedFor(side: 'appellant' | 'appellee') {
  return {
    ai_generated: true,
    side,
    filename: `ai-generated-${side}-brief.txt`,
    brief_text: `QUESTION PRESENTED\nDRAFTED ${side.toUpperCase()} BRIEF`,
    suggested_title: '',
    model_output: 'drafted analysis',
    model: 'large',
    pages: 4,
    structured_brief: {
      summary: 'drafted',
      parties: [side],
      claims: ['c'],
      argument_bullets: ['a'],
    },
    source_truncated: false,
    draft_truncated: false,
  }
}

function briefFile(name: string) {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], name, {
    type: 'application/pdf',
  })
}

function input(overrides: Partial<StartHearingInput> = {}): StartHearingInput {
  return {
    id: 'one-brief',
    title: 'Untitled hearing',
    plaintiffBrief: briefFile('mine.pdf'),
    defenseBrief: null,
    generateOpposingBrief: true,
    judgeNote: '',
    panelAgents: [],
    sessionLength: '15min',
    questioningMode: 'full_accuracy',
    showDeliberation: false,
    includeBriefAnalysis: true,
    courtMode: 'appellate_oral',
    userRole: 'appellant',
    interruptionDelaySec: 0,
    openingBlockSec: 120,
    kernelBackend: false,
    judgeFace: 'judge-1',
    speechTerms: [],
    ...overrides,
  }
}

function routeApi(opposing: (body: { user_role: string }) => unknown) {
  mockedApi.GET.mockResolvedValue({ data: SERVICES, error: undefined } as never)
  mockedApi.POST.mockImplementation((async (path: string, options: { body: never }) => {
    if (path === '/api/documents/analyze') return { data: OWN_ANALYSIS, error: undefined }
    if (path === '/api/documents/opposing-brief') return opposing(options.body)
    return { data: {}, error: undefined }
  }) as never)
}

const postsTo = (path: string) => mockedApi.POST.mock.calls.filter(([p]) => p === path)

describe('generating the other side when counsel has one brief', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setAccessToken('test-token')
    useHearingSessionStore.setState({ sessions: {} })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("reads counsel's brief once and seats the draft in the appellee's slot", async () => {
    routeApi((body) => ({
      data: draftedFor(body.user_role === 'appellant' ? 'appellee' : 'appellant'),
      error: undefined,
    }))

    await prepareHearingSession(input())

    expect(postsTo('/api/documents/analyze')).toHaveLength(1)
    const [[, options]] = postsTo('/api/documents/opposing-brief') as [[string, { body: unknown }]]
    expect(options.body).toEqual({ source_text: 'COUNSEL BRIEF TEXT', user_role: 'appellant' })

    const session = useHearingSessionStore.getState().sessions['one-brief']
    expect(session?.status).toBe('reviewing')
    expect(session?.plaintiff?.extractedText).toBe('COUNSEL BRIEF TEXT')
    expect(session?.plaintiff?.aiGenerated).toBeFalsy()
    expect(session?.defense?.aiGenerated).toBe(true)
    expect(session?.defense?.extractedText).toContain('DRAFTED APPELLEE BRIEF')
    expect(session?.defense?.structuredBrief?.summary).toBe('drafted')
    expect(session?.title).toBe('Search and Seizure Appeal')
  })

  it('feeds the drafted brief to agenda generation as the opposing brief', async () => {
    routeApi(() => ({ data: draftedFor('appellee'), error: undefined }))
    await prepareHearingSession(input())

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response('data: {"type":"done","data":{"predictions":[]}}\n\n', { status: 200 }),
      )
    await startHearingSession({ id: 'one-brief', sessionLength: '15min' })

    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as Record<string, string>
    expect(body.appellant_brief).toBe('COUNSEL BRIEF TEXT')
    expect(body.appellee_brief).toContain('DRAFTED APPELLEE BRIEF')
  })

  it("puts counsel in the appellee's slot and drafts the appellant's brief", async () => {
    routeApi(() => ({ data: draftedFor('appellant'), error: undefined }))

    await prepareHearingSession(
      input({ userRole: 'appellee', plaintiffBrief: null, defenseBrief: briefFile('mine.pdf') }),
    )

    const [[, options]] = postsTo('/api/documents/opposing-brief') as [[string, { body: unknown }]]
    expect(options.body).toMatchObject({ user_role: 'appellee' })
    const session = useHearingSessionStore.getState().sessions['one-brief']
    expect(session?.defense?.extractedText).toBe('COUNSEL BRIEF TEXT')
    expect(session?.plaintiff?.aiGenerated).toBe(true)
  })

  it('surfaces a drafting failure and leaves the session in error', async () => {
    routeApi(() => ({
      data: undefined,
      error: { detail: 'The opposing brief came back incomplete; try again' },
    }))

    await expect(prepareHearingSession(input())).rejects.toThrow(/came back incomplete/)
    expect(useHearingSessionStore.getState().sessions['one-brief']?.status).toBe('error')
  })

  it('keeps the text of both briefs in the saved snapshot, so the hearing can be retried', async () => {
    routeApi(() => ({ data: draftedFor('appellee'), error: undefined }))
    mockedApi.PATCH.mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(),
    } as never)
    await prepareHearingSession(input())
    useHearingSessionStore.getState().patchSession('one-brief', {
      transcript: [
        {
          id: 't1',
          speaker: 'plaintiff',
          role: 'Counsel',
          time: '0:01',
          text: 'May it please the court.',
        },
      ],
    })

    await persistHearingContent('one-brief')
    type Snapshot = {
      plaintiff: { extractedText: string }
      defense: { extractedText: string; aiGenerated: boolean }
    }
    const calls = mockedApi.PATCH.mock.calls as unknown as [
      string,
      { body: { content?: Snapshot } },
    ][]
    const content = calls.map(([, options]) => options.body.content).find(Boolean)
    expect(content).toBeDefined()
    expect(content!.plaintiff.extractedText).toBe('COUNSEL BRIEF TEXT')
    expect(content!.defense.aiGenerated).toBe(true)
    expect(content!.defense.extractedText).toContain('DRAFTED APPELLEE BRIEF')
  })
})
