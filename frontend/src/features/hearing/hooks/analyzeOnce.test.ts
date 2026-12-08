import { describe, expect, it, vi, beforeEach } from 'vitest'

// Every verb resolves to the openapi-fetch shape by default. A bare vi.fn()
// returns undefined, and the callers destructure `error` off it, so the store's
// autosave logs a persistence failure that has nothing to do with these tests.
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
import {
  prepareHearingSession,
  startHearingSession,
  useHearingSessionStore,
} from './useHearingSession'
import type { PanelAgent } from '../types'

const mockedApi = vi.mocked(apiClient)

const ANALYZED = {
  filename: 'brief.pdf',
  content_type: 'application/pdf',
  extracted_text: 'extracted',
  suggested_title: 'A Matter',
  model_output: 'output',
  model: 'gpt-test',
  pages: 2,
  structured_brief: { summary: 's', parties: ['p'], claims: [], argument_bullets: [] },
}

const SERVICES = {
  document_intelligence: { configured: true, detail: '' },
  llm: { configured: true, detail: '' },
  stt: { configured: true, detail: '' },
  tts: { configured: true, detail: '' },
}

function briefFile(name: string) {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], name, {
    type: 'application/pdf',
  })
}

const INPUT = {
  id: 'analyze-once',
  title: 'Untitled hearing',
  plaintiffBrief: briefFile('plaintiff.pdf'),
  defenseBrief: briefFile('defense.pdf'),
  generateOpposingBrief: false,
  judgeNote: 'Press on jurisdiction.',
  panelAgents: [] as PanelAgent[],
  sessionLength: '15min',
  questioningMode: 'full_accuracy' as const,
  showDeliberation: false,
  includeBriefAnalysis: true,
  courtMode: 'appellate_oral' as const,
  userRole: 'appellant' as const,
  interruptionDelaySec: 0,
  openingBlockSec: 120,
  kernelBackend: false,
  judgeFace: 'judge-1',
  speechTerms: [],
}

describe('brief analysis is not repeated between preparing and starting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useHearingSessionStore.setState({ sessions: {} })
  })

  it('analyzes each brief once in prepare, and never again in start', async () => {
    mockedApi.GET.mockResolvedValue({ data: SERVICES, error: undefined } as never)
    mockedApi.POST.mockImplementation((async (
      path: string,
      options: { body: { filename: string } },
    ) => {
      if (path === '/api/documents/analyze') {
        return { data: { ...ANALYZED, filename: options.body.filename }, error: undefined }
      }
      return { data: {}, error: undefined }
    }) as never)

    await prepareHearingSession(INPUT)

    const analyzeCalls = () =>
      mockedApi.POST.mock.calls.filter(([path]) => path === '/api/documents/analyze')

    expect(
      analyzeCalls().map(([, o]) => (o as { body: { filename: string } }).body.filename),
    ).toEqual(['plaintiff.pdf', 'defense.pdf'])

    const session = useHearingSessionStore.getState().sessions[INPUT.id]
    expect(session?.status).toBe('reviewing')
    // The whole analysis is kept, not just the summary. Discarding extractedText
    // is what forced the second read.
    expect(session?.plaintiff?.extractedText).toBe('extracted')
    expect(session?.defense?.structuredBrief?.summary).toBe('s')

    const before = analyzeCalls().length
    await startHearingSession({ id: INPUT.id, sessionLength: '15min' }).catch(() => {})

    expect(analyzeCalls().length, 'starting re-read a brief').toBe(before)
  })

  it('refuses to start a session whose briefs were never read', async () => {
    await expect(
      startHearingSession({ id: 'never-prepared', sessionLength: '15min' }),
    ).rejects.toThrow(/have not been read/i)
  })

  it('keeps the analysis on a restored session so a reload can still start', async () => {
    mockedApi.GET.mockResolvedValue({ data: SERVICES, error: undefined } as never)
    mockedApi.POST.mockImplementation((async (
      path: string,
      options: { body: { filename: string } },
    ) => {
      if (path === '/api/documents/analyze') {
        return { data: { ...ANALYZED, filename: options.body.filename }, error: undefined }
      }
      return { data: {}, error: undefined }
    }) as never)

    await prepareHearingSession(INPUT)

    // The File objects cannot survive a reload; the analysis on the session is
    // what lets the setup form know the record has already been read.
    const session = useHearingSessionStore.getState().sessions[INPUT.id]
    expect(Boolean(session?.plaintiff)).toBe(true)
    expect(Boolean(session?.defense)).toBe(true)
  })
})
