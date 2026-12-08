/* Retrying a hearing: a fresh copy with the same briefs and setup.
 *
 * The earlier attempt is never touched. The copy gets its own id, so nothing
 * the first attempt left behind can reach it: the server keys its spend
 * budget, score history, and the bench's question counts by hearing id, and
 * the client keys transcript, scores, and deliberations the same way. */

import { getAudioPlaybackQueue } from '../../lib/audio'
import { sessionWritesSettled, useHistoryStore } from '../../stores/historyStore'
import {
  persistHearingContent,
  READY_STATUS_MESSAGE,
  useHearingSessionStore,
  type HearingSession,
} from './hooks/useHearingSession'
import { restoredPipeline } from './pipeline'

/**
 * Where each field of a hearing comes from. `setup` is what counsel chose or
 * the briefs produced before argument, and is carried into a retry. `attempt`
 * is what one argument produced, and is left behind. `identity` is the
 * hearing's own.
 *
 * Typed against every key, so a field added to `HearingSession` fails the
 * build here until someone decides which it is.
 */
const FIELD_ORIGIN = {
  id: 'identity',
  title: 'identity',

  judgeNote: 'setup',
  panelAgents: 'setup',
  plaintiff: 'setup',
  defense: 'setup',
  agenda: 'setup',
  court: 'setup',
  caseSummary: 'setup',
  legalIssues: 'setup',
  azureServices: 'setup',
  sessionLength: 'setup',
  questioningMode: 'setup',
  showDeliberation: 'setup',
  courtMode: 'setup',
  userRole: 'setup',
  interruptionDelaySec: 'setup',
  openingBlockSec: 'setup',
  judgeSettings: 'setup',
  kernelBackend: 'setup',
  judgeFace: 'setup',
  benchVoice: 'setup',
  transcriber: 'setup',
  speechTerms: 'setup',
  predictedTopicSets: 'setup',
  includeBriefAnalysis: 'setup',

  status: 'attempt',
  statusMessage: 'attempt',
  benchProgress: 'attempt',
  transcript: 'attempt',
  scores: 'attempt',
  decorum: 'attempt',
  ended: 'attempt',
  evaluation: 'attempt',
  evaluationState: 'attempt',
  pipeline: 'attempt',
  reviewOnly: 'attempt',
} as const satisfies Record<keyof HearingSession, 'identity' | 'setup' | 'attempt'>

type SetupField = {
  [Key in keyof typeof FIELD_ORIGIN]: (typeof FIELD_ORIGIN)[Key] extends 'setup' ? Key : never
}[keyof typeof FIELD_ORIGIN]

export type RetryAvailability = { kind: 'available' } | { kind: 'unavailable'; reason: string }

const BRIEFS_NOT_ON_FILE =
  'The briefs for this hearing are no longer on file, so it cannot be argued again from here. Start a new hearing and add them again.'

/**
 * Whether this hearing holds everything the bench needs to hear it again.
 * Hearings saved before retries existed kept neither the briefs' text nor the
 * agenda, and a very large hearing gives them up to fit its transcript.
 */
export function retryAvailability(session: HearingSession | undefined): RetryAvailability {
  if (!session || session.status !== 'ready') {
    return { kind: 'unavailable', reason: 'This hearing has not finished setting up.' }
  }
  if (
    !session.predictedTopicSets ||
    !session.plaintiff?.extractedText ||
    !session.defense?.extractedText
  ) {
    return { kind: 'unavailable', reason: BRIEFS_NOT_ON_FILE }
  }
  return { kind: 'available' }
}

/** The same hearing with nothing argued yet: its setup, and an empty record. */
export function freshAttemptFrom(
  source: HearingSession,
  id: string,
  title: string,
): HearingSession {
  const setup = Object.fromEntries(
    Object.entries(source).filter(([key]) => FIELD_ORIGIN[key as keyof HearingSession] === 'setup'),
  ) as Pick<HearingSession, SetupField>
  return {
    ...setup,
    id,
    title,
    status: 'ready',
    statusMessage: READY_STATUS_MESSAGE,
    transcript: [],
    scores: [],
    // The agenda search already ran; a pending pipeline would look stuck.
    pipeline: restoredPipeline(),
  }
}

const ATTEMPT_SUFFIX = / \(attempt (\d+)\)$/
// The session API caps titles at 200 characters; leave room for the suffix.
const MAX_BASE_TITLE_CHARS = 180

/**
 * Name the next attempt so the sidebar can tell it from the earlier ones:
 * "Smith v. Jones", then "Smith v. Jones (attempt 2)", and so on. Counts past
 * the highest attempt already listed, so retrying the first attempt twice
 * gives 2 and then 3, not two hearings both called "attempt 2".
 */
export function nextAttemptTitle(title: string, existingTitles: readonly string[]): string {
  const base = title.replace(ATTEMPT_SUFFIX, '').slice(0, MAX_BASE_TITLE_CHARS)
  let highest = 1
  for (const existing of existingTitles) {
    if (existing.replace(ATTEMPT_SUFFIX, '') !== base) continue
    const attempt = Number(ATTEMPT_SUFFIX.exec(existing)?.[1] ?? 1)
    if (attempt > highest) highest = attempt
  }
  return `${base} (attempt ${highest + 1})`
}

/**
 * Open a fresh copy of a hearing and return its id, or null when the hearing
 * cannot be retried. The caller navigates; the earlier attempt is left exactly
 * as it was and stays in the sidebar.
 */
export function retryHearing(sourceId: string): string | null {
  const source = useHearingSessionStore.getState().sessions[sourceId]
  if (!source || retryAvailability(source).kind !== 'available') return null

  const history = useHistoryStore.getState()
  const title = nextAttemptTitle(
    source.title,
    history.byMode.hearing.map((entry) => entry.title),
  )
  const id = history.createStarted('hearing', title)
  useHearingSessionStore.getState().setSession(id, freshAttemptFrom(source, id, title))

  // The earlier bench may still be mid-sentence. Its voice must not carry
  // into the new hearing's opening.
  getAudioPlaybackQueue().stop()

  // Saved at once, behind the row's own create: the copy's setup exists
  // nowhere else until then, and a reload would find an empty hearing.
  void sessionWritesSettled(id).then(() => persistHearingContent(id, { force: true }))
  return id
}
