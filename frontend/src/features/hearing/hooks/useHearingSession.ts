import { useMutation } from '@tanstack/react-query'
import { create } from 'zustand'
import { useHistoryStore } from '../../../stores/historyStore'
import { apiBaseUrl, apiClient } from '../../../api/client'
import { waitForAccessToken } from '../../../lib/auth-token'
import type { components } from '../../../api/types'
import { type PipelineEvent, advancePipeline, initialPipeline, restoredPipeline } from '../pipeline'
import { DEFAULT_OPENING_BLOCK_SEC } from '../sessionLength'
import type { BenchProgress } from '../benchProgress'
import { type DecorumReport, parseDecorumReport } from '../decorum'
import { type EvaluationState, type HearingEvaluation, parseHearingEvaluation } from '../evaluation'
import type {
  AgendaItem,
  AgentQuestionCandidate,
  CourtMode,
  DeliberationRound,
  HearingPipeline,
  MctsNode,
  PanelAgent,
  QuestioningMode,
  Score,
  StructuredBriefAnalysis,
  Turn,
  UserRole,
} from '../types'
import { judgeFaceById } from '../../courtroom-3d/avatar/judgeFaces'
import { MAX_MANUAL_SPEECH_TERMS } from '../speechPhrases'

const NUM_PREDICTIONS = 5

type DocumentAnalyzeResponse = components['schemas']['DocumentAnalyzeResponse']
type OpposingBriefResponse = components['schemas']['OpposingBriefResponse']
type TopicPredictionRequest = components['schemas']['TopicPredictionRequest']
type HearingAzureServicesResponse = components['schemas']['HearingAzureServicesResponse']

type HearingStatus = 'preparing' | 'reviewing' | 'ready' | 'error'

export interface HearingDocumentResult {
  filename: string
  pages: number
  model: string
  extractedText: string
  suggestedTitle: string
  modelOutput: string
  structuredBrief: StructuredBriefAnalysis | null
  /**
   * Written by The Bench for the side counsel did not upload. The text is the
   * brief itself, so unlike an uploaded one it survives the saved snapshot:
   * there is no file to go back to.
   */
  aiGenerated?: boolean
}

export interface HearingSession {
  id: string
  title: string
  judgeNote: string
  panelAgents: PanelAgent[]
  status: HearingStatus
  /** Only set in full accuracy, where the round waits for every judge. */
  benchProgress?: BenchProgress
  statusMessage: string
  plaintiff: HearingDocumentResult | null
  defense: HearingDocumentResult | null
  agenda: AgendaItem[]
  transcript: Turn[]
  scores: Score[]
  /** Latest courtroom-manner report from the silent decorum checker. */
  decorum?: DecorumReport
  /** Court whose decorum guide scores rubric Section 6 (court_guides.toml id). */
  court?: string
  /** Counsel ended the hearing; the floor does not reopen. */
  ended?: boolean
  /** The rubric evaluation, once the backend has scored the ended hearing. */
  evaluation?: HearingEvaluation
  /** Live-only: where the evaluation stands. Not saved. */
  evaluationState?: EvaluationState
  caseSummary: string
  legalIssues: string[]
  azureServices: HearingAzureServicesResponse | null
  sessionLength: string
  questioningMode: QuestioningMode
  showDeliberation: boolean
  courtMode: CourtMode
  userRole: UserRole
  interruptionDelaySec: number
  /** Seconds of opening argument the bench must sit through before it may ask. */
  openingBlockSec: number
  /**
   * Counsel's bench settings, as sent in the config frame's `judge_settings`
   * (setting id to chosen option ids). Absent or null for a hearing set up
   * without them.
   */
  judgeSettings?: Record<string, string[]> | null
  /** Ask the engine for its experimental path (`kernel_backend` on the config frame). */
  kernelBackend: boolean
  /** Preset face seated on the bench (`JUDGE_FACES` id). */
  judgeFace: string
  /**
   * The optional voice counsel chose for the bench (a `/api/bench-voices` id),
   * sent in the config frame's `bench_voice`. Absent or null is the standard voice.
   */
  benchVoice?: string | null
  /**
   * Who turns counsel's speech into text. 'elevenlabs' is the opt-in
   * ElevenLabs Scribe; absent or null is the standard transcriber (Azure).
   */
  transcriber?: Transcriber | null
  /** Counsel's own speech-recognition hints from setup; see speechPhrases.ts. */
  speechTerms: string[]
  predictedTopicSets: TimelineDonePayload | null
  pipeline: HearingPipeline
  includeBriefAnalysis: boolean
  /**
   * Reopened from a saved attempt: it can be read, and retried as a fresh copy,
   * but never reconnects to the bench. The server keeps no live state for it.
   */
  reviewOnly?: boolean
}

// Deliberation rounds are live-only state: they are not part of the persisted
// snapshot, so a restored hearing shows the transcript of record without the
// bench's internal candidate grid.
const MAX_DELIBERATION_ROUNDS = 50

interface HearingSessionState {
  sessions: Record<string, HearingSession>
  deliberations: Record<string, DeliberationRound[]>
  setSession: (id: string, session: HearingSession) => void
  patchSession: (id: string, patch: Partial<HearingSession>) => void
  appendTranscriptTurn: (id: string, turn: Turn) => void
  /** Record one agent_question event, grouping candidates by the backend's shared batch timestamp. */
  appendDeliberationCandidate: (
    id: string,
    candidate: AgentQuestionCandidate,
    timestamp: string,
  ) => void
}

export const useHearingSessionStore = create<HearingSessionState>((set) => ({
  sessions: {},
  deliberations: {},
  setSession: (id, session) => set((state) => ({ sessions: { ...state.sessions, [id]: session } })),
  patchSession: (id, patch) =>
    set((state) => {
      const current = state.sessions[id]
      if (!current) return state
      return { sessions: { ...state.sessions, [id]: { ...current, ...patch } } }
    }),
  appendTranscriptTurn: (id, turn) =>
    set((state) => {
      const current = state.sessions[id]
      if (!current) return state
      return {
        sessions: {
          ...state.sessions,
          [id]: { ...current, transcript: [...current.transcript, turn] },
        },
      }
    }),
  appendDeliberationCandidate: (id, candidate, timestamp) =>
    set((state) => {
      const rounds = state.deliberations[id] ?? []
      const latest = rounds[rounds.length - 1]
      let next: DeliberationRound[]
      if (latest && latest.timestamp === timestamp) {
        next = [
          ...rounds.slice(0, -1),
          { ...latest, candidates: [...latest.candidates, candidate] },
        ]
      } else {
        next = [
          ...rounds,
          {
            id: `${id}-${timestamp}-${rounds.length}`,
            timestamp,
            candidates: [candidate],
          },
        ]
      }
      return {
        deliberations: { ...state.deliberations, [id]: next.slice(-MAX_DELIBERATION_ROUNDS) },
      }
    }),
}))

// ── Client-authoritative content persistence ──────────────────────────────
// The hearing transcript/scores/agenda live in this store while a hearing runs.
// At end-of-hearing we PATCH a snapshot into the session doc (/api/sessions),
// and on reopen we restore it, the backend stores it as an opaque blob and
// only scopes it by the authenticated user. See docs/architecture.md.

const HEARING_CONTENT_VERSION = 4
const HEARING_SNAPSHOT_MAX_BYTES = 800 * 1024
const SAVED_MODEL_OUTPUT_CHARS = 20_000
const SAVED_CASE_SUMMARY_CHARS = 20_000
const SAVED_LEGAL_ISSUES = 50
const SAVED_TITLE_CHARS = 500
const SAVED_AGENDA_ID_CHARS = 200
const SAVED_AGENDA_LABEL_CHARS = 500
const SAVED_AGENDA_DESCRIPTION_CHARS = 2_000
const SAVED_SCORE_COUNT = 20
const SAVED_SCORE_TEXT_CHARS = 2_000
const SAVED_DOCUMENT_METADATA_CHARS = 500
// What a retry sends the bench: mirrors MAX_FRAME_BRIEF_CHARS in useHearingLiveLoop.ts.
// A generated brief is at most 40,000 characters, so it is always kept whole.
const SAVED_BRIEF_TEXT_CHARS = 200_000

interface HearingContent {
  version: number
  title: string
  status: HearingStatus
  agenda: AgendaItem[]
  transcript: Turn[]
  scores: Score[]
  decorum?: DecorumReport
  court?: string
  ended?: boolean
  evaluation?: HearingEvaluation
  caseSummary: string
  legalIssues: string[]
  plaintiff: HearingDocumentResult | null
  defense: HearingDocumentResult | null
  azureServices: HearingAzureServicesResponse | null
  sessionLength: string
  questioningMode: QuestioningMode
  showDeliberation: boolean
  courtMode: CourtMode
  userRole: UserRole
  interruptionDelaySec: number
  openingBlockSec?: number
  judgeSettings?: Record<string, string[]> | null
  kernelBackend?: boolean
  judgeFace?: string
  benchVoice?: string | null
  transcriber?: Transcriber | null
  speechTerms?: string[]
  includeBriefAnalysis: boolean
  predictedTopicSets: TimelineDonePayload | null
  judgeNote?: string
  panelAgents?: PanelAgent[]
  snapshotTruncated?: boolean
}

/**
 * Bench settings as they may be saved and restored: a bounded map of ids to
 * id lists, or null. The backend checks the ids against its own catalog when
 * the hearing starts, so this only keeps the snapshot small and well-formed.
 */
export function parseJudgeSettings(value: unknown): Record<string, string[]> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const settings: Record<string, string[]> = {}
  for (const [key, raw] of Object.entries(value).slice(0, 64)) {
    if (!Array.isArray(raw)) continue
    settings[key.slice(0, 64)] = raw
      .filter((item): item is string => typeof item === 'string')
      .slice(0, 8)
      .map((item) => item.slice(0, 64))
  }
  return settings
}

/**
 * A bench voice id as it may be saved and restored: a short lowercase id, or
 * null for the standard voice. The backend decides whether it still offers it.
 */
export function parseBenchVoice(value: unknown): string | null {
  return typeof value === 'string' && /^[a-z0-9_]{1,64}$/.test(value) ? value : null
}

/** The opt-in transcribers. The standard one (Azure) is null. */
export type Transcriber = 'elevenlabs'

export function parseTranscriber(value: unknown): Transcriber | null {
  return value === 'elevenlabs' ? value : null
}

function toHearingContent(session: HearingSession): HearingContent {
  const plaintiff = compactDocument(session.plaintiff)
  const defense = compactDocument(session.defense)
  const base: HearingContent = {
    version: HEARING_CONTENT_VERSION,
    title: session.title.slice(0, SAVED_TITLE_CHARS),
    status: session.status,
    agenda: session.agenda.slice(0, 100).map((item) => ({
      ...item,
      id: item.id.slice(0, SAVED_AGENDA_ID_CHARS),
      label: item.label.slice(0, SAVED_AGENDA_LABEL_CHARS),
      ...(item.description
        ? { description: item.description.slice(0, SAVED_AGENDA_DESCRIPTION_CHARS) }
        : {}),
    })),
    transcript: [],
    scores: session.scores.slice(0, SAVED_SCORE_COUNT).map((score) => ({
      ...score,
      id: score.id.slice(0, SAVED_AGENDA_ID_CHARS),
      label: score.label.slice(0, SAVED_AGENDA_LABEL_CHARS),
      hint: score.hint.slice(0, SAVED_SCORE_TEXT_CHARS),
    })),
    // parseDecorumReport re-applies the item, note, and text bounds.
    ...(session.decorum ? { decorum: parseDecorumReport(session.decorum) } : {}),
    ...(session.court ? { court: session.court.slice(0, 64) } : {}),
    ...(session.ended ? { ended: true } : {}),
    // parseHearingEvaluation re-applies every row, quote, and text bound.
    ...(session.evaluation ? { evaluation: parseHearingEvaluation(session.evaluation) } : {}),
    caseSummary: session.caseSummary.slice(0, SAVED_CASE_SUMMARY_CHARS),
    legalIssues: session.legalIssues
      .slice(0, SAVED_LEGAL_ISSUES)
      .map((issue) => issue.slice(0, 2_000)),
    plaintiff,
    defense,
    azureServices: session.azureServices,
    sessionLength: session.sessionLength,
    questioningMode: session.questioningMode,
    showDeliberation: session.showDeliberation,
    courtMode: session.courtMode,
    userRole: session.userRole,
    interruptionDelaySec: session.interruptionDelaySec,
    openingBlockSec: session.openingBlockSec,
    judgeSettings: parseJudgeSettings(session.judgeSettings),
    kernelBackend: session.kernelBackend,
    judgeFace: session.judgeFace,
    benchVoice: parseBenchVoice(session.benchVoice),
    transcriber: parseTranscriber(session.transcriber),
    speechTerms: session.speechTerms.slice(0, MAX_MANUAL_SPEECH_TERMS),
    includeBriefAnalysis: session.includeBriefAnalysis,
    judgeNote: session.judgeNote.slice(0, 4_000),
    panelAgents: session.panelAgents.slice(0, 12).map((agent) => ({
      ...agent,
      description: agent.description.slice(0, 8_000),
      extra_prompt: agent.extra_prompt.slice(0, 2_000),
      example_questions: agent.example_questions.slice(0, 20),
      triggers: agent.triggers.slice(0, 20),
    })),
    // With the briefs' text, this is what a retry needs to seat the same bench
    // without another agenda search.
    predictedTopicSets: session.predictedTopicSets,
  }
  const encoder = new TextEncoder()
  // The attempt is the record; what a retry needs is a convenience. When both
  // will not fit, the retry material goes first so no turn is lost to it.
  const fullBytes =
    encoder.encode(JSON.stringify(base)).byteLength +
    encoder.encode(JSON.stringify(session.transcript)).byteLength
  if (fullBytes > HEARING_SNAPSHOT_MAX_BYTES) dropRetryMaterial(base)
  const baseWasEmergencyCompacted = fitBaseToSnapshotBudget(base, encoder)
  const baseBytes = encoder.encode(JSON.stringify(base)).byteLength
  // The base was measured without the trailing `snapshotTruncated` flag;
  // reserve its bytes so a snapshot filled to the brim stays inside the budget.
  const flagBytes = encoder.encode(',"snapshotTruncated":false').byteLength
  let remainingBytes = Math.max(0, HEARING_SNAPSHOT_MAX_BYTES - baseBytes - flagBytes)
  const transcript: Turn[] = []
  for (let index = session.transcript.length - 1; index >= 0; index -= 1) {
    const turn = session.transcript[index]
    if (!turn) continue
    const turnBytes = encoder.encode(JSON.stringify(turn)).byteLength + 1
    if (turnBytes > remainingBytes) break
    transcript.unshift(turn)
    remainingBytes -= turnBytes
  }
  return {
    ...base,
    transcript,
    snapshotTruncated:
      transcript.length !== session.transcript.length ||
      documentWasCompacted(session.plaintiff, base.plaintiff) ||
      documentWasCompacted(session.defense, base.defense) ||
      baseWasEmergencyCompacted ||
      session.title.length > SAVED_TITLE_CHARS ||
      session.caseSummary.length > SAVED_CASE_SUMMARY_CHARS ||
      session.legalIssues.length > SAVED_LEGAL_ISSUES ||
      session.agenda.length > 100 ||
      session.scores.length > SAVED_SCORE_COUNT ||
      (session.predictedTopicSets !== null && base.predictedTopicSets === null),
  }
}

function fitBaseToSnapshotBudget(base: HearingContent, encoder: TextEncoder): boolean {
  const byteLength = () => encoder.encode(JSON.stringify(base)).byteLength
  if (byteLength() <= HEARING_SNAPSHOT_MAX_BYTES) return false

  const shrinkers: Array<() => void> = [
    () => {
      dropRetryMaterial(base)
    },
    () => {
      base.agenda = base.agenda.map((item) => ({
        id: item.id,
        label: item.label,
        status: item.status,
      }))
    },
    () => {
      base.legalIssues = base.legalIssues.map((issue) => issue.slice(0, 500))
    },
    () => {
      base.scores = base.scores.map((score) => ({ ...score, hint: '' }))
    },
    () => {
      base.plaintiff = compactDocumentWithoutAnalysis(base.plaintiff)
      base.defense = compactDocumentWithoutAnalysis(base.defense)
    },
    () => {
      base.plaintiff = base.plaintiff ? { ...base.plaintiff, extractedText: '' } : null
      base.defense = base.defense ? { ...base.defense, extractedText: '' } : null
    },
    () => {
      base.caseSummary = base.caseSummary.slice(0, 2_000)
      base.azureServices = null
    },
    () => {
      base.agenda = []
      base.legalIssues = []
    },
    () => {
      base.scores = []
      base.decorum = undefined
      base.plaintiff = null
      base.defense = null
    },
    // The evaluation is the hearing's result; it goes last.
    () => {
      base.evaluation = undefined
    },
  ]

  for (const shrink of shrinkers) {
    shrink()
    if (byteLength() <= HEARING_SNAPSHOT_MAX_BYTES) return true
  }

  // All externally-derived bulk fields are gone by this point. Keep a final
  // deterministic fallback so future schema growth cannot cross the server cap.
  base.title = 'Saved hearing'
  base.caseSummary = ''
  return true
}

function compactDocument(document: HearingDocumentResult | null): HearingDocumentResult | null {
  if (!document) return null
  return {
    ...document,
    filename: document.filename.slice(0, SAVED_DOCUMENT_METADATA_CHARS),
    model: document.model.slice(0, SAVED_DOCUMENT_METADATA_CHARS),
    suggestedTitle: document.suggestedTitle.slice(0, SAVED_DOCUMENT_METADATA_CHARS),
    extractedText: document.extractedText.slice(0, SAVED_BRIEF_TEXT_CHARS),
    modelOutput: document.modelOutput.slice(0, SAVED_MODEL_OUTPUT_CHARS),
  }
}

function compactDocumentWithoutAnalysis(
  document: HearingDocumentResult | null,
): HearingDocumentResult | null {
  return document ? { ...document, modelOutput: '' } : null
}

/**
 * Give up what only a retry reads: the uploaded briefs' text and the agenda
 * search results. A generated brief keeps its text, because counsel can still
 * open and download it from a saved hearing and there is no file to go back to.
 */
function dropRetryMaterial(base: HearingContent): void {
  const withoutUploadedText = (document: HearingDocumentResult | null) =>
    document && !document.aiGenerated ? { ...document, extractedText: '' } : document
  base.plaintiff = withoutUploadedText(base.plaintiff)
  base.defense = withoutUploadedText(base.defense)
  base.predictedTopicSets = null
}

function documentWasCompacted(
  original: HearingDocumentResult | null,
  saved: HearingDocumentResult | null,
): boolean {
  if (!original) return false
  if (!saved) return true
  return (
    saved.extractedText.length < original.extractedText.length ||
    saved.modelOutput.length < original.modelOutput.length
  )
}

/** statusMessage marker for hearings restored from a saved snapshot. */
export const RESTORED_STATUS_MESSAGE = 'Restored from your saved hearing'

/** statusMessage for a hearing that is ready and has not been argued yet. */
export const READY_STATUS_MESSAGE = 'The bench is ready for argument'

function fromHearingContent(id: string, content: Partial<HearingContent>): HearingSession {
  const evaluation = parseHearingEvaluation(content.evaluation)
  const predictedTopicSets = parseTopicSets(content.predictedTopicSets)
  // A saved attempt is read, not resumed: the server kept none of its live
  // state. A hearing saved before counsel said anything has no attempt to
  // protect (at most the presiding judge's opening is in it), so it goes live
  // again, unless the snapshot had to give up what the bench needs.
  const holdsAnAttempt =
    (content.transcript ?? []).some((turn) => turn.speaker === 'plaintiff') ||
    (content.scores?.length ?? 0) > 0 ||
    content.ended === true
  const reviewOnly = holdsAnAttempt || predictedTopicSets === null
  return {
    id,
    title: content.title ?? 'Untitled hearing',
    judgeNote: content.judgeNote ?? '',
    panelAgents: content.panelAgents ?? [],
    status: 'ready',
    statusMessage: reviewOnly ? RESTORED_STATUS_MESSAGE : READY_STATUS_MESSAGE,
    reviewOnly,
    plaintiff: content.plaintiff ?? null,
    defense: content.defense ?? null,
    agenda: content.agenda ?? [],
    transcript: content.transcript ?? [],
    scores: content.scores ?? [],
    decorum: parseDecorumReport(content.decorum),
    court: typeof content.court === 'string' ? content.court : undefined,
    ended: content.ended === true,
    evaluation,
    // Ended but never scored: the connection closed while the bench was
    // scoring. A reopened hearing is read-only, so say so rather than spin.
    evaluationState:
      content.ended === true && !evaluation
        ? {
            kind: 'interrupted',
            message:
              'This hearing ended before its evaluation finished, and a reopened hearing cannot be scored again.',
          }
        : undefined,
    caseSummary: content.caseSummary ?? '',
    legalIssues: content.legalIssues ?? [],
    azureServices: content.azureServices ?? null,
    sessionLength: content.sessionLength ?? '15min',
    questioningMode: content.questioningMode ?? 'full_accuracy',
    showDeliberation: content.showDeliberation ?? false,
    courtMode: content.courtMode ?? 'appellate_oral',
    userRole: content.userRole ?? 'appellant',
    interruptionDelaySec: content.interruptionDelaySec ?? 0,
    openingBlockSec: content.openingBlockSec ?? DEFAULT_OPENING_BLOCK_SEC,
    judgeSettings: parseJudgeSettings(content.judgeSettings),
    kernelBackend: content.kernelBackend ?? false,
    judgeFace: judgeFaceById(content.judgeFace).id,
    benchVoice: parseBenchVoice(content.benchVoice),
    transcriber: parseTranscriber(content.transcriber),
    speechTerms: content.speechTerms ?? [],
    predictedTopicSets,
    // Generation already ran before the snapshot; a pending pipeline would
    // make the restored hearing look stuck mid-search.
    pipeline: restoredPipeline(),
    includeBriefAnalysis: content.includeBriefAnalysis ?? false,
  }
}

function parseTopicSets(value: unknown): TimelineDonePayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as TimelineDonePayload
}

/**
 * Persist the current hearing's content snapshot. Best-effort; never throws.
 *
 * `force` saves a hearing that has no transcript or scores yet. A retried
 * hearing needs it: its setup exists nowhere else, so without a snapshot a
 * reload before the first word would leave an empty shell.
 */
export async function persistHearingContent(
  id: string,
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  const session = useHearingSessionStore.getState().sessions[id]
  if (!session) return
  // Nothing worth restoring until the hearing has produced transcript or scores.
  if (!force && session.transcript.length === 0 && session.scores.length === 0) return
  const body = { content: toHearingContent(session) as unknown as Record<string, unknown> }
  try {
    // Wait for the auth token (and retry once on 401) so a snapshot taken just
    // after a token rotation isn't dropped on the floor.
    await waitForAccessToken()
    let res = await apiClient.PATCH('/api/sessions/{session_id}', {
      params: { path: { session_id: id } },
      body,
    })
    if (res.response?.status === 401) {
      await waitForAccessToken()
      res = await apiClient.PATCH('/api/sessions/{session_id}', {
        params: { path: { session_id: id } },
        body,
      })
    }
    if (res.error) console.warn('[hearing] failed to persist session content', res.error)
  } catch (error) {
    console.warn('[hearing] failed to persist session content', error)
  }
}

/**
 * Restore a hearing into the store from its saved content (e.g. after reload).
 * Returns true if a session is present afterward. Best-effort; never throws.
 */
export async function restoreHearingContent(id: string): Promise<boolean> {
  if (useHearingSessionStore.getState().sessions[id]) return true
  try {
    // After a reload this fires before AuthBootstrap sets the token; wait for it
    // (and retry once on 401) so the restore GET isn't sent unauthenticated.
    await waitForAccessToken()
    let res = await apiClient.GET('/api/sessions/{session_id}', {
      params: { path: { session_id: id } },
    })
    if (res.response?.status === 401) {
      await waitForAccessToken()
      res = await apiClient.GET('/api/sessions/{session_id}', {
        params: { path: { session_id: id } },
      })
    }
    const { data, error } = res
    if (error || !data?.content) return false
    const content = data.content as Partial<HearingContent>
    useHearingSessionStore.getState().setSession(id, fromHearingContent(id, content))
    return true
  } catch (error) {
    console.warn('[hearing] failed to restore session content', error)
    return false
  }
}

export interface StartHearingInput {
  id: string
  title: string
  /** Null only for the side The Bench drafts when `generateOpposingBrief` is on. */
  plaintiffBrief: File | null
  defenseBrief: File | null
  /** Counsel uploaded only their own brief; write the other side's. */
  generateOpposingBrief: boolean
  judgeNote: string
  panelAgents: PanelAgent[]
  sessionLength: string
  questioningMode: QuestioningMode
  showDeliberation: boolean
  includeBriefAnalysis: boolean
  courtMode: CourtMode
  userRole: UserRole
  interruptionDelaySec: number
  openingBlockSec: number
  judgeSettings?: Record<string, string[]> | null
  kernelBackend: boolean
  judgeFace: string
  benchVoice?: string | null
  transcriber?: Transcriber | null
  speechTerms: string[]
  court?: string
}

export interface TimelineTopic {
  title: string
  description?: string
}

export interface TimelinePrediction {
  lens?: string
  topics?: TimelineTopic[]
}

export interface TimelineDonePayload {
  case_summary?: string
  key_legal_issues?: string[]
  predictions?: TimelinePrediction[]
}

interface TimelineEvent {
  type?: string
  phase?: string
  detail?: string
  data?: unknown
}

/**
 * Fold one event into a session's pipeline. Kept out of the mutations so both
 * phases advance the same pipeline without duplicating the read-modify-write.
 */
function advanceSession(id: string, event: PipelineEvent, statusMessage?: string) {
  const { sessions, patchSession } = useHearingSessionStore.getState()
  const current = sessions[id]
  if (!current) return
  patchSession(id, {
    pipeline: advancePipeline(current.pipeline, event),
    ...(statusMessage ? { statusMessage } : {}),
  })
}

/**
 * Phase one: check services and read both briefs.
 *
 * This is the only place a brief is sent to `/api/documents/analyze`. The full
 * `HearingDocumentResult` lands on the session, so the review panel and the
 * projected timeline both read the same analysis. Analyzing for the review and
 * then again to start cost two Document Intelligence extractions and two LLM
 * passes per brief, and burned two usage-quota units that bought nothing.
 */
export async function prepareHearingSession(input: StartHearingInput) {
  const { setSession, patchSession } = useHearingSessionStore.getState()
  setSession(input.id, createInitialSession(input))
  const advance = advanceSession.bind(null, input.id)
  {
    try {
      // Immediate motion the instant Begin is clicked, before any network round-trip.
      advance({ type: 'services', status: 'active' }, 'Checking the hearing services')
      const azureServices = await getAzureServices()
      // Keep the checked result on the session so the readiness panel reflects
      // it (and it survives persistence/restore on reload).
      patchSession(input.id, { azureServices })
      const ready = readyServiceCount(azureServices)
      advance(
        { type: 'services', status: 'done', detail: `${ready}/4` },
        serviceSummary(azureServices),
      )

      const { plaintiff, defense } = input.generateOpposingBrief
        ? await readOwnBriefAndDraftTheOther(input, advance)
        : await readBothBriefs(input, advance)

      const generatedTitle = deriveHearingTitle(plaintiff, defense, input.title)
      useHistoryStore.getState().rename('hearing', input.id, generatedTitle)
      patchSession(input.id, {
        title: generatedTitle,
        plaintiff,
        defense,
        status: 'reviewing',
        statusMessage: 'The record is analyzed',
      })
      advance({
        type: 'parse',
        status: 'done',
        detail: `${plaintiff.pages + defense.pages} pages · ${plaintiff.model}`,
        meta: { pages: plaintiff.pages + defense.pages },
      })

      return { plaintiff, defense }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Reading the briefs failed'
      advance({ type: 'error', message }, message)
      patchSession(input.id, { status: 'error' })
      throw error
    }
  }
}

type Advance = (event: PipelineEvent, statusMessage?: string) => void

async function readBothBriefs(input: StartHearingInput, advance: Advance) {
  if (!input.plaintiffBrief || !input.defenseBrief) {
    throw new Error('Add both briefs, or let The Bench draft the other side.')
  }
  advance(
    { type: 'parse', status: 'active', detail: "Appellant's brief" },
    "Reading the appellant's brief",
  )
  const plaintiff = await analyzeDocument(input.plaintiffBrief)
  useHearingSessionStore.getState().patchSession(input.id, { plaintiff })
  advance(
    { type: 'parse', status: 'active', detail: "Appellee's brief" },
    "Reading the appellee's brief",
  )
  const defense = await analyzeDocument(input.defenseBrief)
  return { plaintiff, defense }
}

/**
 * Counsel's brief is read exactly as an uploaded one would be; the other side
 * is drafted from its extracted text and lands in the slot an uploaded
 * opposing brief would fill, so the agenda, the review, and the bench read it
 * without knowing the difference. Plaintiff is the appellant's slot throughout.
 */
async function readOwnBriefAndDraftTheOther(input: StartHearingInput, advance: Advance) {
  const ownSide = input.userRole === 'appellant' ? 'plaintiff' : 'defense'
  const ownFile = ownSide === 'plaintiff' ? input.plaintiffBrief : input.defenseBrief
  if (!ownFile) throw new Error('Add your brief so The Bench can answer it.')
  const otherRole = input.userRole === 'appellant' ? 'appellee' : 'appellant'

  advance({ type: 'parse', status: 'active', detail: 'Your brief' }, 'Reading your brief')
  const own = await analyzeDocument(ownFile)
  useHearingSessionStore.getState().patchSession(input.id, { [ownSide]: own })

  advance(
    { type: 'parse', status: 'active', detail: `Drafting the ${otherRole}'s brief` },
    `Drafting the ${otherRole}'s brief`,
  )
  const drafted = await generateOpposingBrief(own.extractedText, input.userRole)
  return ownSide === 'plaintiff'
    ? { plaintiff: own, defense: drafted }
    : { plaintiff: drafted, defense: own }
}

/** React wrapper. The work itself is `prepareHearingSession`. */
export function usePrepareHearing() {
  return useMutation({ mutationFn: prepareHearingSession })
}

/**
 * Phase two: build the projected agenda from the analysis already on the
 * session. Never re-reads a brief. If the documents are missing the session
 * was not prepared, and starting would silently analyze them a second time.
 */
export async function startHearingSession({
  id,
  sessionLength,
}: {
  id: string
  sessionLength: string
}) {
  const { patchSession } = useHearingSessionStore.getState()
  const session = useHearingSessionStore.getState().sessions[id]
  if (!session?.plaintiff || !session.defense) {
    throw new Error('The briefs have not been read yet.')
  }
  const advance = advanceSession.bind(null, id)
  {
    try {
      patchSession(id, { status: 'preparing' })
      advance({ type: 'parse', status: 'done' }, 'Generating projected hearing agenda')

      await streamProjectedTimeline(
        {
          appellant_brief: session.plaintiff.extractedText,
          appellee_brief: session.defense.extractedText,
          num_predictions: NUM_PREDICTIONS,
          proceeding_type: `hearing · ${sessionLength}`,
          seed: stableSeed(id),
        },
        (event) => {
          const pipelineEvent = toPipelineEvent(event)
          if (pipelineEvent) advance(pipelineEvent, statusMessageFor(event))

          if (event.type === 'done') {
            const payload = parseTimelineDone(event.data)
            patchSession(id, {
              status: 'ready',
              statusMessage: READY_STATUS_MESSAGE,
              agenda: agendaFromTimeline(payload),
              caseSummary: payload.case_summary ?? '',
              legalIssues: Array.isArray(payload.key_legal_issues) ? payload.key_legal_issues : [],
              predictedTopicSets: payload,
            })
          }
        },
      )

      return useHearingSessionStore.getState().sessions[id]
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Hearing setup failed'
      advance({ type: 'error', message }, message)
      patchSession(id, { status: 'error' })
      throw error
    }
  }
}

/** React wrapper. The work itself is `startHearingSession`. */
export function useStartHearing() {
  return useMutation({ mutationFn: startHearingSession })
}

function createInitialSession(input: StartHearingInput): HearingSession {
  return {
    id: input.id,
    title: input.title,
    judgeNote: input.judgeNote,
    panelAgents: input.panelAgents,
    status: 'preparing',
    statusMessage: 'Preparing the hearing',
    plaintiff: null,
    defense: null,
    agenda: [],
    transcript: [],
    scores: [],
    caseSummary: '',
    legalIssues: [],
    azureServices: null,
    sessionLength: input.sessionLength,
    questioningMode: input.questioningMode,
    showDeliberation: input.showDeliberation,
    courtMode: input.courtMode,
    userRole: input.userRole,
    interruptionDelaySec: input.interruptionDelaySec,
    openingBlockSec: input.openingBlockSec,
    judgeSettings: input.judgeSettings ?? null,
    kernelBackend: input.kernelBackend,
    judgeFace: input.judgeFace,
    benchVoice: input.benchVoice ?? null,
    transcriber: input.transcriber ?? null,
    speechTerms: input.speechTerms,
    court: input.court,
    predictedTopicSets: null,
    pipeline: initialPipeline(),
    includeBriefAnalysis: input.includeBriefAnalysis,
  }
}

async function getAzureServices(): Promise<HearingAzureServicesResponse> {
  const { data, error } = await apiClient.GET('/api/hearing/azure-services')
  if (error) throw new Error(formatApiError(error))
  return data
}

// Mirrors the backend's MAX_SOURCE_BRIEF_CHARS; a longer extraction is mostly appendix.
const MAX_OPPOSING_SOURCE_CHARS = 200_000

async function generateOpposingBrief(
  ownBriefText: string,
  userRole: UserRole,
): Promise<HearingDocumentResult> {
  const { data, error } = await apiClient.POST('/api/documents/opposing-brief', {
    body: {
      source_text: ownBriefText.slice(0, MAX_OPPOSING_SOURCE_CHARS),
      user_role: userRole,
    },
  })
  if (error) throw new Error(formatApiError(error))
  return normalizeOpposingBrief(data)
}

export function normalizeOpposingBrief(data: OpposingBriefResponse): HearingDocumentResult {
  return {
    filename: data.filename,
    pages: data.pages,
    model: data.model,
    extractedText: data.brief_text,
    suggestedTitle: data.suggested_title,
    modelOutput: data.model_output,
    structuredBrief: parseStructuredBrief(data.structured_brief),
    aiGenerated: true,
  }
}

async function analyzeDocument(file: File): Promise<HearingDocumentResult> {
  validateBriefFile(file)
  const { data, error } = await apiClient.POST('/api/documents/analyze', {
    body: {
      filename: file.name,
      content_type: documentContentType(file),
      content_base64: await fileToBase64(file),
      prompt:
        'Prepare this brief for a court simulation hearing. Return the parties, posture, issues, strongest arguments, weaknesses, and likely questions.',
    },
  })
  if (error) throw new Error(formatApiError(error))
  return normalizeDocument(data)
}

const MAX_BRIEF_BYTES = 10 * 1024 * 1024

const DOCUMENT_CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

export function documentContentType(file: File): string {
  if (file.type) return file.type
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return DOCUMENT_CONTENT_TYPES[extension] ?? 'application/octet-stream'
}

export function validateBriefFile(file: File): void {
  if (file.size > MAX_BRIEF_BYTES) {
    throw new Error('Briefs must be 10 MiB or smaller.')
  }
  if (!Object.values(DOCUMENT_CONTENT_TYPES).includes(documentContentType(file))) {
    throw new Error('Briefs must be PDF, DOC, or DOCX files.')
  }
}

function normalizeDocument(data: DocumentAnalyzeResponse): HearingDocumentResult {
  return {
    filename: data.filename,
    pages: data.pages,
    model: data.model,
    extractedText: data.extracted_text,
    suggestedTitle:
      'suggested_title' in data && typeof data.suggested_title === 'string'
        ? data.suggested_title
        : '',
    modelOutput: data.model_output,
    structuredBrief: parseStructuredBrief(data.structured_brief),
  }
}

function parseStructuredBrief(value: unknown): StructuredBriefAnalysis | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const list = (key: string) =>
    Array.isArray(record[key])
      ? record[key].filter((item): item is string => typeof item === 'string')
      : []
  const summary = typeof record.summary === 'string' ? record.summary : ''
  if (
    list('parties').length === 0 &&
    list('claims').length === 0 &&
    list('argument_bullets').length === 0 &&
    summary.trim().length === 0
  ) {
    return null
  }
  return {
    parties: list('parties'),
    claims: list('claims'),
    citedCases: list('cited_cases'),
    argumentBullets: list('argument_bullets'),
    strengths: list('strengths'),
    weaknesses: list('weaknesses'),
    summary,
  }
}

export async function streamProjectedTimeline(
  body: TopicPredictionRequest,
  onEvent: (event: TimelineEvent) => void,
) {
  // Streaming SSE can't go through the typed apiClient, so attach the bearer
  // token by hand, the backend requires auth on this route like the others.
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  // Awaited, like the WebSocket ticket paths above. Read synchronously, this
  // raced AuthBootstrap on a reload straight into a hearing and generated the
  // agenda unauthenticated.
  const token = await waitForAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`${apiBaseUrl}/api/projected-timeline/generate-stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Timeline generation failed with ${response.status}`)
  if (!response.body) throw new Error('Timeline response did not include a stream')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed = false

  const emit = (raw: string) => {
    const event = parseServerSentEvent(raw)
    if (!event) return
    if (event.type === 'error') {
      throw new Error(event.detail?.trim() || 'Timeline generation failed')
    }
    if (event.type === 'done') completed = true
    onEvent(event)
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const events = buffer.split('\n\n')
    buffer = events.pop() ?? ''
    for (const raw of events) emit(raw)
  }
  if (buffer.trim()) emit(buffer)
  if (!completed) throw new Error('Timeline stream ended before completion')
}

function parseServerSentEvent(raw: string): TimelineEvent | null {
  const dataLine = raw
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('data:'))
  if (!dataLine) return null
  const json = dataLine.slice('data:'.length).trim()
  if (!json) return null
  const parsed: unknown = JSON.parse(json)
  return parsed && typeof parsed === 'object' ? (parsed as TimelineEvent) : null
}

function parseTimelineDone(value: unknown): TimelineDonePayload {
  if (!value || typeof value !== 'object') return {}
  return value as TimelineDonePayload
}

function agendaFromTimeline(payload: TimelineDonePayload): AgendaItem[] {
  const firstPrediction = payload.predictions?.[0]
  const topics = firstPrediction?.topics ?? []
  return topics.map((topic, index) => ({
    id: `${index + 1}`,
    label: topic.title,
    description: topic.description,
    status: index === 0 ? 'active' : 'pending',
  }))
}

function deriveHearingTitle(
  plaintiff: HearingDocumentResult,
  defense: HearingDocumentResult,
  fallback: string,
): string {
  const title = normalizeGeneratedTitle(plaintiff.suggestedTitle || defense.suggestedTitle)
  return title || fallback
}

function normalizeGeneratedTitle(value: string): string {
  const cleaned = value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,;:.\s]+$/g, '')
  if (!cleaned) return ''
  return cleaned.split(' ').slice(0, 10).join(' ')
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`))
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') {
        reject(new Error(`Could not read ${file.name}`))
        return
      }
      resolve(result.split(',')[1] ?? '')
    }
    reader.readAsDataURL(file)
  })
}

function formatApiError(error: unknown): string {
  if (error && typeof error === 'object' && 'detail' in error) {
    const detail = (error as { detail?: unknown }).detail
    if (typeof detail === 'string') return detail
  }
  return 'Backend document analysis failed'
}

function readyServiceCount(services: HearingAzureServicesResponse): number {
  return [services.document_intelligence, services.llm, services.stt, services.tts].filter(
    (service) => service.configured,
  ).length
}

function serviceSummary(services: HearingAzureServicesResponse): string {
  return `Hearing services ready: ${readyServiceCount(services)} of 4`
}

// Translate a backend SSE event into a pipeline reducer event (or null to ignore).
function toPipelineEvent(event: TimelineEvent): PipelineEvent | null {
  switch (event.type) {
    case 'status': {
      if (event.phase === 'extracting') return { type: 'issues', detail: event.detail }
      if (event.phase === 'agendas') return { type: 'agendas', total: NUM_PREDICTIONS }
      if (event.phase === 'mcts' || event.phase === 'refinement') {
        return { type: 'mcts', detail: event.detail }
      }
      return null
    }
    case 'agenda':
      return { type: 'agenda' }
    case 'node': {
      const node = parseMctsNode(event.data)
      return node ? { type: 'node', node } : null
    }
    case 'done':
      return { type: 'done' }
    default:
      return null
  }
}

function parseMctsNode(data: unknown): MctsNode | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (typeof d.id !== 'number' || typeof d.p !== 'number' || typeof d.d !== 'number') return null
  return {
    id: d.id,
    parent: d.p,
    depth: d.d,
    title: typeof d.t === 'string' ? conciseNodeTitle(d.t) : '',
  }
}

function conciseNodeTitle(title: string): string {
  const words = title.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean)
  return words.slice(0, 10).join(' ')
}

function statusMessageFor(event: TimelineEvent): string | undefined {
  if (event.type === 'status') return eventDetail(event)
  if (event.type === 'agenda') return 'Receiving agenda candidates'
  return undefined
}

function eventDetail(value: unknown): string {
  if (!value || typeof value !== 'object') return 'Preparing the agenda'
  const phase = 'phase' in value && typeof value.phase === 'string' ? value.phase : 'working'
  const detail = 'detail' in value && typeof value.detail === 'string' ? value.detail : ''
  return detail ? `${phase}: ${detail}` : 'Preparing the agenda'
}

function stableSeed(id: string): number {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}
