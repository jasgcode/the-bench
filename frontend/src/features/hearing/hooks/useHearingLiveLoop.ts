import { useCallback, useEffect, useRef, useState } from 'react'
import { apiBaseUrl, apiClient } from '../../../api/client'
import { enqueueSpokenAudio, getAudioPlaybackQueue } from '../../../lib/audio'
import { parseVisemeTrack } from '../../courtroom-3d/avatar/speech'
import { chooseBenchAgent, completeBenchAgent, startBenchRound } from '../benchProgress'
import { buildSpeechPhraseList } from '../speechPhrases'
import { sessionLengthToSeconds } from '../sessionLength'
import { useAudioStore } from '../../../stores/audioStore'
import type { AgendaItem, PanelAgent, Score, Speaker, Turn } from '../types'
import {
  persistHearingContent,
  useHearingSessionStore,
  type HearingSession,
} from './useHearingSession'
import {
  createBrowserSpeechRecognizer,
  type BrowserSpeechRecognizer,
} from './useAzureSpeechRecognizer'
import { createScribeSpeechRecognizer } from './scribeSpeechRecognizer'
import { createHearingAutosave, type HearingAutosave } from './hearingAutosave'
import { parseDecorumReport } from '../decorum'
import { parseEvaluationState, parseHearingEvaluation } from '../evaluation'

export type HearingLiveStatus =
  | 'disconnected'
  | 'connecting'
  | 'ready'
  | 'recording'
  | 'ended'
  | 'error'

interface LiveLoopState {
  status: HearingLiveStatus
  message: string
  canRecord: boolean
  recording: boolean
  interimTranscript: string
  startRecording: () => Promise<void>
  stopRecording: () => void
  /** End the hearing for good and ask the backend to score it. */
  endHearing: () => void
  /** True while a socket is open that can still take an end_hearing frame. */
  canEnd: boolean
}

type JsonRecord = Record<string, unknown>

interface WebsocketEvent {
  type?: string
  data?: unknown
}

type LiveLoopConfig = Pick<
  HearingSession,
  | 'agenda'
  | 'benchVoice'
  | 'transcriber'
  | 'caseSummary'
  | 'court'
  | 'courtMode'
  | 'defense'
  | 'interruptionDelaySec'
  | 'kernelBackend'
  | 'openingBlockSec'
  | 'judgeNote'
  | 'judgeSettings'
  | 'legalIssues'
  | 'panelAgents'
  | 'plaintiff'
  | 'predictedTopicSets'
  | 'questioningMode'
  | 'reviewOnly'
  | 'sessionLength'
  | 'showDeliberation'
  | 'speechTerms'
  | 'status'
  | 'title'
  | 'userRole'
>

const SCORE_FIELDS = [
  { id: 'clarity', label: 'Clarity', key: 'clarity' },
  { id: 'legal_reasoning', label: 'Legal reasoning', key: 'legal_reasoning' },
  { id: 'responsiveness', label: 'Responsiveness', key: 'responsiveness' },
  { id: 'persuasiveness', label: 'Persuasiveness', key: 'persuasiveness' },
] as const

export function useHearingLiveLoop(
  sessionId: string,
  config: LiveLoopConfig | undefined,
): LiveLoopState {
  const appendTranscriptTurn = useHearingSessionStore((s) => s.appendTranscriptTurn)
  const appendDeliberationCandidate = useHearingSessionStore((s) => s.appendDeliberationCandidate)
  const patchSession = useHearingSessionStore((s) => s.patchSession)
  const [status, setStatus] = useState<HearingLiveStatus>('disconnected')
  const [message, setMessage] = useState('Waiting for hearing setup')
  const [interimTranscript, setInterimTranscript] = useState('')
  // Bumped once when the socket closes before the bench has answered, which
  // re-runs the connect effect with a fresh ticket. One attempt only.
  const [connectAttempt, setConnectAttempt] = useState(0)
  const wsRef = useRef<WebSocket | null>(null)
  const recognizerRef = useRef<BrowserSpeechRecognizer | null>(null)
  // Set once ElevenLabs transcription fails in this hearing; later recordings
  // go straight to the standard transcriber.
  const scribeFellBackRef = useRef(false)
  const configRef = useRef<LiveLoopConfig | undefined>(config)
  const autosaveRef = useRef<HearingAutosave | null>(null)

  useEffect(() => {
    const autosave = createHearingAutosave(() => persistHearingContent(sessionId))
    autosaveRef.current = autosave
    return () => {
      autosave.cancel()
      if (autosaveRef.current === autosave) autosaveRef.current = null
    }
  }, [sessionId])

  const scheduleAutosave = useCallback(() => autosaveRef.current?.schedule(), [])

  useEffect(() => {
    configRef.current = config
  }, [config])

  const appendTurn = useCallback(
    (speaker: Speaker, role: string, text: string) => {
      const cleanText = text.trim()
      if (!cleanText) return
      const turn: Turn = {
        id: `${speaker}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        speaker,
        role,
        time: currentTime(),
        text: cleanText,
      }
      appendTranscriptTurn(sessionId, turn)
      scheduleAutosave()
    },
    [appendTranscriptTurn, scheduleAutosave, sessionId],
  )

  const applyScores = useCallback(
    (data: JsonRecord) => {
      const current = useHearingSessionStore.getState().sessions[sessionId]
      if (!current) return
      const feedback = stringField(data, 'feedback')
      const nextScores: Score[] = SCORE_FIELDS.map((field) => {
        const previous = current.scores.find((score) => score.id === field.id)
        const value = scoreValue(data[field.key])
        return {
          id: field.id,
          label: field.label,
          value,
          delta: previous ? value - previous.value : 0,
          hint: feedback || previous?.hint || 'Live argument score',
        }
      })
      patchSession(sessionId, { scores: nextScores })
      scheduleAutosave()
    },
    [patchSession, scheduleAutosave, sessionId],
  )

  // *caption* is the text the clip speaks, for judge captions on the stage.
  const playAudio = useCallback((data: JsonRecord, caption?: string) => {
    const audio = stringField(data, 'audio')
    if (!audio) return
    const { muted, volume } = useAudioStore.getState()
    const queue = getAudioPlaybackQueue()
    queue.setMuted(muted)
    queue.setVolume(volume)
    if (muted) return
    const format = stringField(data, 'audio_format') || 'mpeg'
    // A bench turn from Azure carries a viseme track; anything else (another
    // provider, a degraded turn) leaves the avatar on loudness.
    const visemes = parseVisemeTrack(data.visemes) ?? undefined
    enqueueSpokenAudio(audio, format, { caption, visemes })
  }, [])

  useEffect(() => {
    const unsubscribe = useAudioStore.subscribe((state) => {
      const queue = getAudioPlaybackQueue()
      queue.setMuted(state.muted)
      queue.setVolume(state.volume)
    })
    return unsubscribe
  }, [])

  const stopRecording = useCallback(() => {
    const recognizer = recognizerRef.current
    recognizerRef.current = null
    setInterimTranscript('')
    if (recognizer) {
      void recognizer.stop().catch((error: unknown) => {
        console.warn('Could not stop the speech recognizer', error)
      })
    }

    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) {
      sendJson(ws, { type: 'phase_change', data: { phase: 'READY', stt_source: 'browser' } })
      setStatus('ready')
      setMessage('Connected to the bench')
    } else {
      setStatus('disconnected')
      setMessage('Disconnected from the bench')
    }

    // End-of-hearing: snapshot transcript/scores/agenda so they survive reload.
    void persistHearingContent(sessionId)
  }, [sessionId])

  const endHearing = useCallback(() => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    const recognizer = recognizerRef.current
    recognizerRef.current = null
    setInterimTranscript('')
    if (recognizer) {
      void recognizer.stop().catch((error: unknown) => {
        console.warn('Could not stop the speech recognizer', error)
      })
    }
    // The server never kept the briefs' text; the evaluator checks citations
    // against them, so they ride on the frame that ends the hearing.
    const current = configRef.current
    const ownSide = current?.userRole === 'appellee' ? current.defense : current?.plaintiff
    const otherSide = current?.userRole === 'appellee' ? current.plaintiff : current?.defense
    sendJson(ws, {
      type: 'end_hearing',
      data: {
        student_brief: briefPayload(ownSide),
        opposing_brief: briefPayload(otherSide),
      },
    })
    patchSession(sessionId, { ended: true, evaluationState: { kind: 'running' } })
    setStatus('ended')
    setMessage('Hearing ended. The bench is scoring your argument.')
  }, [patchSession, sessionId])

  const startRecording = useCallback(async () => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setStatus('error')
      setMessage('Not connected to the bench yet')
      return
    }
    if (recognizerRef.current) return

    setMessage('Requesting microphone access')

    const shared = {
      onRecognizing: setInterimTranscript,
      onRecognized: (text: string) => {
        const socket = wsRef.current
        if (!socket || socket.readyState !== WebSocket.OPEN) return
        sendJson(socket, { type: 'browser_transcript', data: { text } })
      },
      phrases: speechPhrasesFor(configRef.current),
    }
    const reportError = (errorMessage: string) => {
      setStatus('error')
      setMessage(errorMessage)
    }
    const startStandard = async () => {
      const recognizer = await createBrowserSpeechRecognizer({ ...shared, onError: reportError })
      recognizerRef.current = recognizer
      await recognizer.start()
    }

    try {
      let notice = 'Listening'
      if (configRef.current?.transcriber === 'elevenlabs' && !scribeFellBackRef.current) {
        try {
          const scribe: BrowserSpeechRecognizer = await createScribeSpeechRecognizer({
            ...shared,
            // ElevenLabs failed mid-argument: the standard transcriber takes
            // over for the rest of this hearing, as the bench voice does.
            onError: (errorMessage) => {
              if (recognizerRef.current !== scribe) return
              recognizerRef.current = null
              scribeFellBackRef.current = true
              console.warn('ElevenLabs transcription failed; using the standard one', errorMessage)
              void startStandard().then(
                () => setMessage(`${errorMessage} Switched to the standard transcriber.`),
                (error: unknown) => reportError(describeConnectionError(error)),
              )
            },
          })
          recognizerRef.current = scribe
          await scribe.start()
        } catch (error) {
          recognizerRef.current = null
          scribeFellBackRef.current = true
          console.warn('ElevenLabs transcription did not start; using the standard one', error)
          await startStandard()
          notice = 'Listening with the standard transcriber (ElevenLabs was unavailable)'
        }
      } else {
        await startStandard()
      }
      sendJson(ws, { type: 'phase_change', data: { phase: 'RECORDING', stt_source: 'browser' } })
      setStatus('recording')
      setMessage(notice)
    } catch (error) {
      recognizerRef.current = null
      setInterimTranscript('')
      setStatus('error')
      setMessage(describeConnectionError(error))
    }
  }, [])

  useEffect(() => {
    const current = configRef.current
    // An ended hearing never reconnects, so the bench cannot hear more argument.
    const ended = useHearingSessionStore.getState().sessions[sessionId]?.ended === true
    if (current?.status !== 'ready' || !current.predictedTopicSets || ended || current.reviewOnly) {
      setStatus('disconnected')
      // A saved attempt never reconnects: live tracker state is not durable,
      // so a reopened one is for reading. The saved agenda used to be null,
      // which kept it offline by accident; `reviewOnly` now says it outright.
      setMessage(
        current?.reviewOnly
          ? 'This is a saved attempt. You can read it, but not continue it.'
          : 'Waiting for hearing setup',
      )
      return
    }

    let disposed = false
    let activeSocket: WebSocket | null = null
    // Whether the bench said anything on this socket. Not whether it opened:
    // the server accepts a dial it is about to refuse, so that the close can
    // carry its reason, and the browser reports that socket as open.
    let benchAnswered = false
    let redialTimer: ReturnType<typeof setTimeout> | null = null
    setStatus('connecting')
    setMessage('Connecting to the bench')

    void (async () => {
      try {
        const { data, error } = await apiClient.POST('/api/auth/ws-ticket', {
          body: { sessionId },
        })
        if (error || !data) throw new Error('Could not authorize the live hearing connection')
        if (disposed) return

        const ws = new WebSocket(websocketUrl(sessionId, data.ticket))
        activeSocket = ws
        wsRef.current = ws
        setMessage('Connecting to the bench')

        ws.onopen = () => {
          const openSession = configRef.current
          if (!openSession) return
          sendJson(ws, {
            type: 'config',
            data: {
              agents: panelAgentsPayload(openSession.panelAgents),
              panel_instructions: openSession.judgeNote.trim(),
              brief_summary: openSession.caseSummary || openSession.plaintiff?.modelOutput || '',
              opposing_brief:
                openSession.defense?.modelOutput || openSession.defense?.extractedText || '',
              // The record the judges are held to: each brief's own text, from
              // which the backend quotes its headings and case descriptions.
              // The plaintiff slot is the appellant's brief whatever counsel's role.
              briefs: {
                appellant: briefPayload(openSession.plaintiff),
                appellee: briefPayload(openSession.defense),
              },
              // The countdown counsel sees. Once it runs out the bench stops
              // starting new rounds.
              argument_seconds: sessionLengthToSeconds(openSession.sessionLength),
              mode: 'courtroom',
              questioning_mode: openSession.questioningMode,
              court_mode: openSession.courtMode,
              court: openSession.court,
              user_role: openSession.userRole,
              interruption_delay_sec: openSession.interruptionDelaySec,
              // The uninterrupted opening, which is its own setting. Sending
              // the session length here meant the bench was barred for the
              // entire hearing and never asked anything.
              appellant_block_seconds: openSession.openingBlockSec,
              // Counsel's bench settings. Left out when the hearing was set up
              // without them, which the backend reads as "no settings".
              ...(openSession.judgeSettings ? { judge_settings: openSession.judgeSettings } : {}),
              // The voice counsel opted in to for the bench. Left out for the
              // standard voice, which is also what the backend uses if it no
              // longer offers the one named here.
              ...(openSession.benchVoice ? { bench_voice: openSession.benchVoice } : {}),
              kernel_backend: openSession.kernelBackend,
            },
          })
          // Resuming a restored hearing (transcript already populated), so tell the
          // backend the opening was delivered so it isn't replayed on this reconnect.
          const resuming =
            (useHearingSessionStore.getState().sessions[sessionId]?.transcript.length ?? 0) > 0
          sendJson(ws, {
            type: 'set_agenda',
            data: {
              predicted_topic_sets: openSession.predictedTopicSets,
              agenda_items: agendaPayload(openSession.agenda),
              opening_delivered: resuming,
            },
          })
          setStatus('ready')
          setMessage('Connected to the bench')
        }

        ws.onmessage = (event: MessageEvent<string>) => {
          benchAnswered = true
          const parsed = parseEvent(event.data)
          const data = asRecord(parsed.data)
          switch (parsed.type) {
            case 'config_ack':
              setStatus('ready')
              setMessage('Connected to the bench')
              break
            case 'agenda_set_ack':
              setMessage('The bench is ready')
              break
            case 'phase_update': {
              const phase = stringField(data, 'phase')
              if (phase === 'ENDED') {
                setStatus('ended')
                setMessage('Hearing ended.')
              } else if (phase === 'RECORDING') {
                setStatus('recording')
                setMessage('Listening')
              } else {
                setStatus('ready')
                setMessage('Connected to the bench')
              }
              break
            }
            case 'transcript_update':
              setInterimTranscript('')
              appendTurn('plaintiff', 'Counsel (you)', stringField(data, 'text'))
              break
            case 'argument_score':
              applyScores(data)
              break
            // The silent decorum checker. It never speaks; its report feeds
            // the Courtroom manner panel and the saved review.
            case 'decorum_update': {
              const decorum = parseDecorumReport(data)
              if (decorum) {
                patchSession(sessionId, { decorum })
                scheduleAutosave()
              }
              break
            }
            // The end-of-hearing rubric evaluation: `running`, then a result
            // or a reason there is none. Saved at once; it is the hearing's
            // outcome, not live chatter to debounce.
            case 'hearing_evaluation': {
              const evaluationState = parseEvaluationState(data)
              if (!evaluationState) break
              const evaluation =
                evaluationState.kind === 'done'
                  ? parseHearingEvaluation(data.evaluation)
                  : undefined
              patchSession(sessionId, {
                ended: true,
                evaluationState:
                  evaluationState.kind === 'done' && !evaluation
                    ? { kind: 'error', message: 'The evaluation came back unreadable.' }
                    : evaluationState,
                ...(evaluation ? { evaluation } : {}),
              })
              if (evaluationState.kind !== 'running') void persistHearingContent(sessionId)
              break
            }
            case 'hearing_opening':
              appendTurn(
                'judge',
                stringField(data, 'role') || 'Presiding judge',
                stringField(data, 'text'),
              )
              playAudio(data, stringField(data, 'text'))
              break
            // Full accuracy waits for the whole panel before anything is
            // spoken. This reports which judges have finished so the wait is
            // legible, without leaking the questions themselves.
            case 'bench_progress': {
              const agentId = stringField(data, 'agent_id')
              if (!agentId) {
                // The round-start announce carries no agent. Reset the strip:
                // nobody has completed, and any previous round's chosen judge
                // stops being highlighted.
                patchSession(sessionId, { benchProgress: startBenchRound() })
                break
              }
              const previous = useHearingSessionStore.getState().sessions[sessionId]?.benchProgress
              patchSession(sessionId, {
                benchProgress: completeBenchAgent(previous ?? startBenchRound(), agentId),
              })
              break
            }
            case 'agent_question': {
              // Every candidate feeds the bench, selected or not
              // deliberation panel; only the spoken winner hits the transcript.
              // Opt-in from the hearing setup checkbox.
              if (configRef.current?.showDeliberation) {
                appendDeliberationCandidate(
                  sessionId,
                  {
                    agentId: stringField(data, 'agent_id'),
                    agentName: stringField(data, 'agent_name') || 'Judge',
                    color: stringField(data, 'color') || '#000000',
                    question: stringField(data, 'question'),
                    selected: data.selected !== false,
                    questionType: stringField(data, 'question_type') || undefined,
                  },
                  stringField(data, 'timestamp') || currentTime(),
                )
              }
              if (data.selected !== false) {
                appendTurn(
                  'judge',
                  stringField(data, 'agent_name') || 'Judge',
                  stringField(data, 'question'),
                )
                playAudio(data, stringField(data, 'question'))
                // The round is over the moment its question is spoken. Keep the
                // strip so it can highlight who was chosen; the next round's
                // announce resets it.
                const previous =
                  useHearingSessionStore.getState().sessions[sessionId]?.benchProgress
                const chosenAgentId = stringField(data, 'agent_id')
                if (previous && chosenAgentId) {
                  patchSession(sessionId, {
                    benchProgress: chooseBenchAgent(previous, chosenAgentId),
                  })
                }
              }
              break
            }
            case 'opponent_response':
              appendTurn('defense', 'Opposing counsel', stringField(data, 'argument'))
              playAudio(data)
              break
            case 'stt_error':
              setStatus('error')
              setMessage(stringField(data, 'message') || 'Speech-to-text is unavailable')
              break
            case 'hearing_limit':
              setStatus('error')
              setMessage(stringField(data, 'message') || 'This hearing reached its usage limit')
              break
            // The live analysis budget ran out: the bench stops asking and the
            // live scores stop moving, but the socket stays open. Not an
            // error, so counsel can finish and still end the hearing for a score.
            case 'analysis_limit':
              setMessage(stringField(data, 'message') || ANALYSIS_LIMIT_MESSAGE)
              break
            default:
              break
          }
        }

        ws.onerror = () => {
          setStatus('error')
          setMessage('The connection to the bench failed')
        }

        ws.onclose = (event: CloseEvent) => {
          if (wsRef.current === ws) wsRef.current = null
          if (disposed) return
          if (!benchAnswered) {
            // The hearing never started on this socket: a gate refused the
            // dial, or it raced the previous connection's teardown, which is
            // the usual case when a hearing is retried from a live one. One
            // redial with a fresh ticket, after a pause when the server said
            // another connection still holds the slot. A second failure is
            // reported, not retried.
            if (connectAttempt === 0) {
              setStatus('connecting')
              setMessage('Retrying the live hearing connection')
              redialTimer = setTimeout(
                () => {
                  if (!disposed) setConnectAttempt(1)
                },
                event.code === 4008 ? SLOT_RELEASE_PAUSE_MS : 0,
              )
              return
            }
            setStatus('error')
            setMessage(describeLiveLoopClose(event.code, event.reason))
            return
          }
          // A socket that closes mid-evaluation takes the result with it.
          const closing = useHearingSessionStore.getState().sessions[sessionId]
          if (closing?.evaluationState?.kind === 'running') {
            patchSession(sessionId, {
              evaluationState: {
                kind: 'interrupted',
                message: 'The connection closed before the evaluation finished.',
              },
            })
            void persistHearingContent(sessionId)
          }
          setStatus((currentStatus) => {
            if (currentStatus === 'error' || currentStatus === 'ended') return currentStatus
            setMessage(event.reason || 'Disconnected from the bench')
            return 'disconnected'
          })
        }
      } catch (error) {
        if (disposed) return
        setStatus('error')
        setMessage(describeConnectionError(error))
      }
    })()

    return () => {
      disposed = true
      if (redialTimer !== null) clearTimeout(redialTimer)
      stopRecording()
      activeSocket?.close()
      if (wsRef.current === activeSocket) wsRef.current = null
      // This bench has left the room: whatever it was still saying must not
      // play over the next hearing, which a retry opens straight away.
      getAudioPlaybackQueue().stop()
    }
  }, [
    appendDeliberationCandidate,
    appendTurn,
    applyScores,
    connectAttempt,
    patchSession,
    playAudio,
    config?.predictedTopicSets,
    config?.reviewOnly,
    config?.status,
    scheduleAutosave,
    sessionId,
    stopRecording,
  ])

  return {
    status,
    message,
    canRecord: status === 'ready' || status === 'recording',
    recording: status === 'recording',
    interimTranscript,
    startRecording,
    stopRecording,
    endHearing,
    canEnd: status === 'ready' || status === 'recording' || status === 'ended',
  }
}

// How long to give an earlier connection to let go of the user's one live
// hearing before dialing again. The server cancels that connection's work as
// soon as its socket closes, so this only has to cover the close in transit.
const SLOT_RELEASE_PAUSE_MS = 1_000

// Mirrors MAX_BRIEF_CHARS in backend/domain/hearing_socket/frames.py.
const MAX_FRAME_BRIEF_CHARS = 200_000

// The default text for an `analysis_limit` frame that arrives without a message.
const ANALYSIS_LIMIT_MESSAGE =
  'The bench has used its questions for this hearing. Keep arguing, then end the hearing to get your score.'

function briefPayload(document: HearingSession['plaintiff'] | undefined) {
  if (!document?.extractedText) return null
  return {
    text: document.extractedText.slice(0, MAX_FRAME_BRIEF_CHARS),
    ai_generated: document.aiGenerated === true,
  }
}

function speechPhrasesFor(config: LiveLoopConfig | undefined): string[] {
  if (!config) return []
  return buildSpeechPhraseList({
    manualTerms: config.speechTerms,
    title: config.title,
    briefs: [config.plaintiff, config.defense],
    caseSummary: config.caseSummary,
    legalIssues: config.legalIssues,
    agenda: config.agenda,
  })
}

export function websocketUrl(sessionId: string, ticket: string): string {
  const url = new URL(apiBaseUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = `/ws/multi-agent/${sessionId}`
  url.searchParams.set('ticket', ticket)
  return url.toString()
}

function sendJson(ws: WebSocket, payload: unknown) {
  ws.send(JSON.stringify(payload))
}

function parseEvent(value: string): WebsocketEvent {
  try {
    const parsed: unknown = JSON.parse(value)
    if (isRecord(parsed)) return parsed as WebsocketEvent
  } catch {
    return {}
  }
  return {}
}

function asRecord(value: unknown): JsonRecord {
  return isRecord(value) ? value : {}
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null
}

function stringField(value: JsonRecord, key: string): string {
  const field = value[key]
  return typeof field === 'string' ? field : ''
}

function scoreValue(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0
  const normalized = numeric <= 10 ? numeric * 10 : numeric
  return Math.max(0, Math.min(100, Math.round(normalized)))
}

function agendaPayload(agenda: AgendaItem[]) {
  return agenda.map((item) => ({
    id: item.id,
    agentId: null,
    topics: [{ title: item.label, description: item.description ?? '' }],
  }))
}

function panelAgentsPayload(agents: PanelAgent[]) {
  if (agents.length === 0) return defaultAgents()
  return agents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    color: agent.color,
    description: agent.description,
    triggers: agent.triggers,
    example_questions: agent.example_questions,
    extra_prompt: agent.extra_prompt,
    version: agent.version ?? 1,
    is_custom: agent.is_custom ?? false,
    voice_id: agent.voice_id ?? '',
  }))
}

function defaultAgents() {
  return [
    {
      id: 'bench-live-clarity',
      name: 'Clarity Judge',
      color: '#5b21b6',
      description: 'Questions counsel when the live argument needs precision or authority.',
      triggers: ['unclear legal standard', 'missing authority', 'unsupported factual claim'],
      example_questions: [
        'What is the limiting principle for your rule?',
        'Which authority most directly supports that proposition?',
      ],
      extra_prompt:
        'Ask concise bench questions focused on clarity, record support, and legal authority.',
      version: 1,
      is_custom: false,
      voice_id: '',
    },
  ]
}

/**
 * Turn a rejected handshake into something counsel can act on.
 *
 * The server accepts the handshake and then closes with a diagnostic code
 * (4001 ticket, 4003 refused, 4008 another connection holds the hearing, 4009
 * beta usage limit). Its `reason` strings are terse, so the codes map to the
 * remedy; anything else falls back to whatever the server said.
 */
export function describeLiveLoopClose(code: number, reason: string): string {
  switch (code) {
    case 4001:
      return 'The live hearing could not be authorized. Start the hearing again.'
    case 4003:
      return 'The live hearing connection was refused. Reload the page and start again.'
    case 4008:
      return 'Another connection still holds this hearing. Wait a few seconds, then start again.'
    case 4009:
      return 'Alpha usage limit reached. The hearing cannot start until the window resets.'
    default:
      return reason || 'Disconnected from the bench'
  }
}

/**
 * Turn a thrown connection failure into something a user can act on.
 *
 * `fetch` rejects with a bare "Failed to fetch" for a dead API, a DNS miss, and
 * a CORS rejection alike. Surfacing that string put browser vocabulary in front
 * of counsel mid-hearing and told them nothing about what to do.
 */
function describeConnectionError(error: unknown): string {
  const raw = error instanceof Error ? error.message : ''
  if (!raw || /failed to fetch|networkerror|load failed/i.test(raw)) {
    return 'Could not reach The Bench. Check your connection, then start the hearing again.'
  }
  return raw
}

function currentTime(): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date())
}
