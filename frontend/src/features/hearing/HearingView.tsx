import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useShallow } from 'zustand/react/shallow'
import { useFeatureAvailability } from '../../api/hooks/useFeatureAvailability'
import { useHistoryStore } from '../../stores/historyStore'
import { AppellantTimer } from './components/AppellantTimer'
import { AgendaPanel } from './components/AgendaPanel'
import { BenchDeliberationPanel } from './components/BenchDeliberationPanel'
import { BenchProgressStrip } from './components/BenchProgressStrip'
import { CourtroomMannerPanel } from './components/CourtroomMannerPanel'
import { EndHearingButton } from './components/EndHearingButton'
import { HearingEvaluationPanel } from './components/HearingEvaluationPanel'
import { HearingInitView } from './components/HearingInitView'
import { ModelOutput } from './components/ModelOutput'
import { DisclosureIcon } from '../../components/shared/icons'
import { TrajectoryPipeline } from './components/TrajectoryPipeline'
import { TranscriptView } from './components/TranscriptView'
import { JudgePanel } from './components/JudgePanel'
import { JudgeStage } from './components/JudgeStage'
import { ListenButton } from './components/ListenButton'
import { RailDisclosure } from './components/RailDisclosure'
import { RetryHearingButton } from './components/RetryHearingButton'
import { GeneratedBriefCard } from './components/GeneratedBriefCard'
import { generatedBriefOf } from './generatedBrief'
import { retryAvailability, retryHearing } from './retryHearing'
import { useAppellantTimer } from './hooks/useAppellantTimer'
import { useArgumentClock } from './hooks/useArgumentClock'
import { useBenchCaption } from './hooks/useBenchCaption'
import { DEFAULT_OPENING_BLOCK_SEC, sessionLengthToSeconds } from './sessionLength'
import { useBenchSpeaking } from './hooks/useBenchSpeaking'
import { stageCue } from './stageCue'
import { useUIStore } from '../../stores/uiStore'
import { useHearingLiveLoop } from './hooks/useHearingLiveLoop'
import { JudgeAvatar } from '../courtroom-3d/avatar/JudgeAvatar'
import { judgeFaceById } from '../courtroom-3d/avatar/judgeFaces'
import { PresentationCoachPanel } from '../presentation-coach/PresentationCoachPanel'
import {
  restoreHearingContent,
  type HearingDocumentResult,
  type HearingSession,
  useHearingSessionStore,
} from './hooks/useHearingSession'
import type { AgendaItem } from './types'

const EMPTY_AGENDA: AgendaItem[] = []

interface HearingViewProps {
  id: string
}

export function HearingView({ id }: HearingViewProps) {
  const entry = useHistoryStore((s) => s.byMode.hearing.find((e) => e.id === id))
  const ensureDraft = useHistoryStore((s) => s.ensureDraft)
  const hydrationStatus = useHistoryStore((s) => s.hydrationStatus)

  useEffect(() => {
    if (!entry && hydrationStatus === 'ready') ensureDraft('hearing', id)
  }, [ensureDraft, entry, hydrationStatus, id])

  if (!entry && hydrationStatus !== 'ready') {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center hearing-body-secondary text-muted">
        {hydrationStatus === 'error'
          ? 'Could not load your hearing history. Refresh to try again.'
          : 'Loading your hearing history…'}
      </div>
    )
  }

  if (!entry || entry.started === false) {
    return <HearingInitView id={id} />
  }

  return <HearingActiveView id={id} />
}

function HearingActiveView({ id }: HearingViewProps) {
  const features = useFeatureAvailability()
  const showDebugUi = features.data?.debug_ui ?? import.meta.env.DEV
  const fallbackTitle = useHistoryStore(
    (s) => s.byMode.hearing.find((e) => e.id === id)?.title ?? 'Untitled hearing',
  )
  const idShort = id.length > 12 ? id.slice(0, 8) : id

  // On (re)open with no in-memory session, e.g. after a reload, restore the
  // saved transcript/scores/agenda from the backend so the hearing is reviewable.
  useEffect(() => {
    void restoreHearingContent(id)
  }, [id])

  // One live loop per hearing view. The stage, its controls, and the rail all
  // read it, so it lives above them rather than inside any one.
  const liveConfig = useLiveConfig(id)
  const liveLoop = useHearingLiveLoop(id, liveConfig)
  // Stamped once, when counsel first starts listening. Deliberately not
  // cleared on stop: the backend measures the opening block against a
  // monotonic clock, so stopping the recorder must not hand counsel a fresh
  // block, and the argument clock keeps running the way a court's would.
  const [argumentStartedAt, setArgumentStartedAt] = useState<number | null>(null)
  const startRecording = () => {
    setArgumentStartedAt((current) => current ?? Date.now())
    void liveLoop.startRecording()
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 py-4 sm:gap-6 sm:py-6">
      <HearingHeader
        id={id}
        idShort={idShort}
        fallbackTitle={fallbackTitle}
        showDebugUi={showDebugUi}
      />

      {/* The judge is the stage; everything else is a glance away in the rail.
          Below xl the rail stacks under the stage, so a phone opens on the face
          and the microphone, not on the agenda. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-6">
        <div className="flex min-w-0 flex-col gap-3">
          <JudgeStagePanel id={id} liveLoop={liveLoop} argumentStartedAt={argumentStartedAt} />
          <StageControls id={id} liveLoop={liveLoop} onStart={startRecording} />
          <EvaluationPanel id={id} liveLoop={liveLoop} />
          {/* Default, not a debug tool: the wait for the bench and the judge it
              chose are part of the hearing. Renders only in full accuracy. */}
          <BenchProgressStrip id={id} />
          <PresentationCoachPanel hearingId={id} counselMicOpen={liveLoop.recording} />
        </div>

        <aside
          aria-label="Hearing details"
          className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto [&>*]:shrink-0"
        >
          <OpeningBlockTimer liveConfig={liveConfig} openingStartedAt={argumentStartedAt} />
          <TranscriptRail id={id} liveLoop={liveLoop} />
          <MannerPanel id={id} live={liveLoop.recording} />
          <RailDisclosure title="Agenda and bench notes">
            <AgendaInfoPanel id={id} />
            <BenchNotesPanel id={id} />
          </RailDisclosure>
          <SessionToolsTray id={id} showDebugUi={showDebugUi} />
        </aside>
      </div>
    </div>
  )
}

function HearingHeader({
  id,
  idShort,
  fallbackTitle,
  showDebugUi,
}: {
  id: string
  idShort: string
  fallbackTitle: string
  showDebugUi: boolean
}) {
  const header = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      return {
        azureServices: session?.azureServices ?? null,
        ended: session?.ended === true,
        hasSession: Boolean(session),
        sessionLength: session?.sessionLength ?? '',
        status: session?.status,
        statusMessage: session?.statusMessage ?? '',
        title: session?.title ?? fallbackTitle,
      }
    }),
  )
  const status = header.status ?? 'preparing'
  // An ended hearing is still `ready` underneath; the header used to say so
  // above the score sheet.
  const statusPresentation = header.ended ? ENDED_PRESENTATION : HEARING_STATUS_PRESENTATION[status]
  const statusMessage = header.ended
    ? 'Argument is closed. The evaluation is below.'
    : header.statusMessage

  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="hearing-eyebrow">Department · Hearing #{idShort}</span>
        <span
          data-status={status}
          className="hearing-badge inline-flex items-center gap-1.5 rounded-full bg-purple-50 px-2.5 py-1 data-[status=error]:bg-danger-soft data-[status=error]:text-danger"
        >
          <span className="relative flex h-1.5 w-1.5">
            {statusPresentation.pulse && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-purple-500 opacity-60" />
            )}
            <span
              data-status={status}
              className="relative inline-flex h-1.5 w-1.5 rounded-full bg-purple-500 data-[status=error]:bg-danger"
            />
          </span>
          {statusPresentation.label}
        </span>
      </div>
      <h1 className="font-display text-2xl leading-tight text-ink sm:text-3xl">{header.title}</h1>
      <DoubleRule />
      {header.hasSession ? (
        <div className="flex max-w-3xl flex-col gap-2 hearing-body-secondary">
          <p>{statusMessage}</p>
          {showDebugUi ? (
            <ServiceReadiness
              services={header.azureServices}
              sessionLength={header.sessionLength}
            />
          ) : null}
        </div>
      ) : (
        <p className="hearing-body-secondary max-w-3xl text-muted">
          This hearing has no backend session yet. Start a new hearing from the sidebar to analyze
          briefs and generate a server-backed agenda.
        </p>
      )}
    </header>
  )
}

const HEARING_STATUS_PRESENTATION = {
  preparing: { label: 'Preparing the bench', pulse: true },
  reviewing: { label: 'Record analyzed', pulse: false },
  ready: { label: 'Ready for argument', pulse: false },
  error: { label: 'Setup needs attention', pulse: false },
} satisfies Record<HearingSession['status'], { label: string; pulse: boolean }>

const ENDED_PRESENTATION = { label: 'Hearing ended', pulse: false }

function PipelinePanel({ id }: { id: string }) {
  const pipeline = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      return session ? { agenda: session.agenda, pipeline: session.pipeline } : null
    }),
  )

  if (!pipeline) return null
  return <TrajectoryPipeline pipeline={pipeline.pipeline} agenda={pipeline.agenda} />
}

/**
 * Everything that sits alongside the argument but is not the argument.
 *
 * Trajectory generation, brief analysis, and bench deliberation each used to be
 * their own card stacked above the transcript, which pushed the thing the user
 * came for below the fold. They are collapsed into one tray, closed by default;
 * further session controls belong here rather than back in the main column.
 */
function SessionToolsTray({ id, showDebugUi }: { id: string; showDebugUi: boolean }) {
  const tray = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      return {
        // The analysis is the only non-debug child, and a hearing that opted
        // out at setup does not render it. Without this the tray opens on an
        // empty box.
        hasBriefs:
          session?.includeBriefAnalysis !== false &&
          Boolean(session?.plaintiff ?? session?.defense),
        preparing: session?.status === 'preparing',
        plaintiff: session?.plaintiff ?? null,
        defense: session?.defense ?? null,
      }
    }),
  )
  const { hasBriefs, preparing } = tray
  // Shown whether or not the analysis was kept: counsel is arguing against it.
  const generated = generatedBriefOf(tray)
  // Opens itself while the hearing is still being built. Clicking Begin
  // argument otherwise landed on an offline transcript with the only sign of
  // progress folded away inside this tray.
  const [open, setOpen] = useState(preparing)
  const wasPreparing = useRef(preparing)
  useEffect(() => {
    if (preparing && !wasPreparing.current) setOpen(true)
    wasPreparing.current = preparing
  }, [preparing])

  // Nothing to put in it: the tray would be an empty accordion.
  if (!showDebugUi && !hasBriefs && !generated) return null

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-bg">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`session-tools-${id}`}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-rail/40"
      >
        <span className="hearing-eyebrow flex-1">Session tools</span>
        <span className="hearing-caption">
          {preparing
            ? 'Building the hearing'
            : open
              ? 'Hide'
              : showDebugUi
                ? 'Brief analysis, trajectory'
                : 'Brief analysis'}
        </span>
        <span
          data-open={open ? 'true' : 'false'}
          className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
        >
          <DisclosureIcon />
        </span>
      </button>

      {open ? (
        <div
          id={`session-tools-${id}`}
          className="flex flex-col gap-4 border-t border-border bg-rail/20 p-4"
        >
          {showDebugUi ? <PipelinePanel id={id} /> : null}
          {generated ? (
            <GeneratedBriefCard document={generated.document} role={generated.role} />
          ) : null}
          <BriefAnalysisPanel id={id} showDebugUi={showDebugUi} />
          {showDebugUi ? <BenchDeliberationPanel id={id} /> : null}
        </div>
      ) : null}
    </section>
  )
}

function BriefAnalysisPanel({ id, showDebugUi }: { id: string; showDebugUi: boolean }) {
  const briefState = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      return {
        defense: session?.defense ?? null,
        enabled: session?.includeBriefAnalysis ?? true,
        plaintiff: session?.plaintiff ?? null,
      }
    }),
  )
  // Opted out at setup: the hearing carries no analysis, so there is nothing
  // to head a row with.
  if (!briefState.enabled) return null

  return (
    <BriefAnalysis
      plaintiff={briefState.plaintiff}
      defense={briefState.defense}
      showDebugUi={showDebugUi}
    />
  )
}

type LiveConfig = ReturnType<typeof useLiveConfig>

function useLiveConfig(id: string) {
  return useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      if (!session) return undefined
      return {
        agenda: session.agenda,
        benchVoice: session.benchVoice,
        transcriber: session.transcriber,
        caseSummary: session.caseSummary,
        court: session.court,
        courtMode: session.courtMode,
        defense: session.defense,
        interruptionDelaySec: session.interruptionDelaySec,
        kernelBackend: session.kernelBackend,
        openingBlockSec: session.openingBlockSec,
        judgeNote: session.judgeNote,
        judgeSettings: session.judgeSettings,
        legalIssues: session.legalIssues,
        panelAgents: session.panelAgents,
        plaintiff: session.plaintiff,
        predictedTopicSets: session.predictedTopicSets,
        questioningMode: session.questioningMode,
        reviewOnly: session.reviewOnly,
        sessionLength: session.sessionLength,
        showDeliberation: session.showDeliberation,
        speechTerms: session.speechTerms,
        status: session.status,
        title: session.title,
        userRole: session.userRole,
      }
    }),
  )
}

type LiveLoop = ReturnType<typeof useHearingLiveLoop>

function OpeningBlockTimer({
  liveConfig,
  openingStartedAt,
}: {
  liveConfig: LiveConfig
  openingStartedAt: number | null
}) {
  const timer = useAppellantTimer({
    courtMode: liveConfig?.courtMode ?? 'appellate_oral',
    userRole: liveConfig?.userRole ?? 'appellant',
    openingBlockSec: liveConfig?.openingBlockSec ?? DEFAULT_OPENING_BLOCK_SEC,
    openingStartedAt,
  })
  return <AppellantTimer timer={timer} />
}

/** The microphone and what the live loop is doing, directly under the judge. */
function StageControls({
  id,
  liveLoop,
  onStart,
}: {
  id: string
  liveLoop: LiveLoop
  onStart: () => void
}) {
  const ended = useHearingSessionStore((s) => s.sessions[id]?.ended === true)
  const reviewOnly = useHearingSessionStore((s) => s.sessions[id]?.reviewOnly === true)
  const counselSpoke = useHearingSessionStore(
    (s) => s.sessions[id]?.transcript.some((turn) => turn.speaker === 'plaintiff') ?? false,
  )
  // Nothing said yet: the hearing is already at its starting point.
  const hasRecord = useHearingSessionStore((s) => (s.sessions[id]?.transcript.length ?? 0) > 0)
  return (
    // Wraps rather than squeezing: the end-hearing confirm is wide enough that
    // the status beside it was truncated to "Lis…" at laptop widths.
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
      <div className="min-w-0 sm:flex-[1_1_10rem]">
        <p className="hearing-body-secondary text-muted sm:truncate">{liveLoop.message}</p>
        {liveLoop.interimTranscript ? (
          <p className="hearing-body-secondary mt-1 italic text-text">
            {liveLoop.interimTranscript}
          </p>
        ) : null}
      </div>
      {ended || reviewOnly ? (
        // Argument is closed, or this is a saved attempt that cannot be
        // continued. The one thing left to do with it is argue it again.
        <div className="sm:ml-auto">
          <RetryControl id={id} variant="retry" />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {hasRecord ? <RetryControl id={id} variant="restart" /> : null}
          <EndHearingButton
            canEnd={liveLoop.canEnd && counselSpoke}
            onEnd={() => liveLoop.endHearing()}
          />
          <ListenButton
            recording={liveLoop.recording}
            canRecord={liveLoop.canRecord}
            onStart={onStart}
            onStop={() => liveLoop.stopRecording()}
          />
        </div>
      )}
    </div>
  )
}

/**
 * Opens a fresh copy of this hearing and goes to it. Leaving this view is what
 * closes the live connection and stops the microphone, so a retry mid-hearing
 * needs no teardown of its own.
 */
function RetryControl({ id, variant }: { id: string; variant: 'restart' | 'retry' }) {
  const navigate = useNavigate()
  // A string, not the availability object: a selector must return a stable value.
  const unavailableReason = useHearingSessionStore((s) => {
    const availability = retryAvailability(s.sessions[id])
    return availability.kind === 'available' ? null : availability.reason
  })
  const scoring = useHearingSessionStore((s) => s.sessions[id]?.evaluationState?.kind === 'running')
  return (
    <RetryHearingButton
      variant={variant}
      availability={
        unavailableReason === null
          ? { kind: 'available' }
          : { kind: 'unavailable', reason: unavailableReason }
      }
      scoring={scoring}
      onRetry={() => {
        const retryId = retryHearing(id)
        if (retryId) void navigate({ to: '/hearing/$id', params: { id: retryId } })
      }}
    />
  )
}

function EvaluationPanel({ id, liveLoop }: { id: string; liveLoop: LiveLoop }) {
  const evaluation = useHearingSessionStore((s) => s.sessions[id]?.evaluation)
  const state = useHearingSessionStore((s) => s.sessions[id]?.evaluationState)
  return (
    <HearingEvaluationPanel
      evaluation={evaluation}
      state={state}
      onRetry={liveLoop.canEnd ? () => liveLoop.endHearing() : undefined}
    />
  )
}

function TranscriptRail({ id, liveLoop }: { id: string; liveLoop: LiveLoop }) {
  const turns = useHearingSessionStore(useShallow((s) => s.sessions[id]?.transcript ?? []))
  return (
    <TranscriptView
      turns={turns}
      liveStatus={liveLoop.status}
      liveMessage={liveLoop.message}
      interimTranscript={liveLoop.interimTranscript}
      recording={liveLoop.recording}
      canRecord={liveLoop.canRecord}
      onStartRecording={() => undefined}
      onStopRecording={() => undefined}
      controls={false}
    />
  )
}

function MannerPanel({ id, live }: { id: string; live: boolean }) {
  const report = useHearingSessionStore((s) => s.sessions[id]?.decorum)
  return <CourtroomMannerPanel report={report} live={live} />
}

function JudgeStagePanel({
  id,
  liveLoop,
  argumentStartedAt,
}: {
  id: string
  liveLoop: LiveLoop
  argumentStartedAt: number | null
}) {
  const faceId = useHearingSessionStore((s) => s.sessions[id]?.judgeFace)
  const sessionLength = useHearingSessionStore((s) => s.sessions[id]?.sessionLength ?? '')
  const preparing = useHearingSessionStore((s) => s.sessions[id]?.status === 'preparing')
  const deliberating = useHearingSessionStore(
    (s) => s.sessions[id]?.benchProgress?.kind === 'evaluating',
  )
  // Scores are stored 0-100; the avatar's mood reads the bench's 0-10 scale.
  const responsiveness = useHearingSessionStore((s) => {
    const score = s.sessions[id]?.scores.find((entry) => entry.id === 'responsiveness')
    return score ? score.value / 10 : null
  })
  // Captions follow the newest bench turn. Select the two strings, not the
  // turn object, so a new transcript array does not re-render the stage.
  const judgeLineId = useHearingSessionStore((s) => latestJudgeTurn(s.sessions[id])?.id ?? null)
  const judgeLineText = useHearingSessionStore((s) => latestJudgeTurn(s.sessions[id])?.text ?? '')
  const captionsEnabled = useUIStore((s) => s.captionsEnabled)
  const setCaptionsEnabled = useUIStore((s) => s.setCaptionsEnabled)
  const speaking = useBenchSpeaking()
  const totalSeconds = sessionLengthToSeconds(sessionLength)
  const remainingSeconds = useArgumentClock(totalSeconds, argumentStartedAt)
  const caption = useBenchCaption(
    captionsEnabled,
    judgeLineId ? { id: judgeLineId, text: judgeLineText } : null,
  )
  const face = judgeFaceById(faceId)

  return (
    <JudgeStage
      avatar={
        <JudgeAvatar
          framed={false}
          modelUrl={face.modelUrl}
          label={`The bench, ${face.label}: ${face.description}`}
          signals={{
            speaking,
            counselSpeaking: liveLoop.status === 'recording',
            deliberating,
            responsiveness,
            degraded: liveLoop.status === 'error',
          }}
        />
      }
      cue={stageCue({
        liveStatus: liveLoop.status,
        preparing,
        benchSpeaking: speaking,
        deliberating,
        remainingSeconds,
        totalSeconds,
      })}
      caption={caption}
      nameplate={face.label}
      captionsEnabled={captionsEnabled}
      onToggleCaptions={() => setCaptionsEnabled(!captionsEnabled)}
    />
  )
}

function latestJudgeTurn(session: HearingSession | undefined) {
  const transcript = session?.transcript
  if (!transcript) return undefined
  for (let index = transcript.length - 1; index >= 0; index -= 1) {
    const turn = transcript[index]
    if (turn?.speaker === 'judge') return turn
  }
  return undefined
}

function BenchNotesPanel({ id }: { id: string }) {
  const judgeNote = useHearingSessionStore((s) => s.sessions[id]?.judgeNote ?? '')
  return <JudgePanel judgeNote={judgeNote} />
}

function AgendaInfoPanel({ id }: { id: string }) {
  const agendaState = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      return {
        agenda: session?.agenda ?? EMPTY_AGENDA,
        caseSummary: session?.caseSummary ?? '',
      }
    }),
  )

  return <AgendaPanel agenda={agendaState.agenda} caseSummary={agendaState.caseSummary} />
}

function ServiceReadiness({
  services,
  sessionLength,
}: {
  services: NonNullable<
    ReturnType<typeof useHearingSessionStore.getState>['sessions'][string]
  >['azureServices']
  sessionLength: string
}) {
  if (!services) {
    return <span>Azure services have not been checked for this session.</span>
  }
  const items = [services.document_intelligence, services.llm, services.stt, services.tts]
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((service) => (
        <span
          key={service.service}
          data-ready={service.configured ? 'true' : 'false'}
          className="
            font-display hearing-badge inline-flex rounded-full border border-border px-2 py-0.5
            data-[ready=true]:border-purple-200 data-[ready=true]:bg-purple-50 data-[ready=true]:text-purple-800
            data-[ready=false]:text-muted
          "
          title={service.detail}
        >
          {service.service}
        </span>
      ))}
      <span className="hearing-eyebrow">{sessionLength}</span>
    </div>
  )
}

/**
 * The analysis, if the hearing was set up to carry it.
 *
 * There is no toggle here. Whether the session carries a brief analysis is
 * decided once in setup; asking again in the live view offered a second
 * control over the same flag and let a hearing that opted out still show a
 * "Show" box next to nothing.
 */
function BriefAnalysis({
  plaintiff,
  defense,
  showDebugUi,
}: {
  plaintiff: HearingDocumentResult | null
  defense: HearingDocumentResult | null
  showDebugUi: boolean
}) {
  const [open, setOpen] = useState(false)
  const briefs = [
    {
      role: plaintiff?.aiGenerated ? "Appellant's brief · AI-generated" : "Appellant's brief",
      doc: plaintiff,
    },
    {
      role: defense?.aiGenerated ? "Appellee's brief · AI-generated" : "Appellee's brief",
      doc: defense,
    },
  ].filter((b): b is { role: string; doc: HearingDocumentResult } => b.doc !== null)

  if (briefs.length === 0) return null

  return (
    <section className="rounded-lg border border-border bg-bg">
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="hearing-eyebrow block">Brief analysis</span>
            <span className="hearing-caption block truncate">{briefs.length} analyzed briefs</span>
          </span>
          <span
            data-open={open ? 'true' : 'false'}
            className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
          >
            <DisclosureIcon />
          </span>
        </button>
      </div>

      {open && (
        <div className="flex flex-col gap-4 border-t border-border p-5">
          {briefs.map(({ role, doc }) => (
            <div
              key={role}
              className="flex flex-col gap-2 border-t border-border pt-4 first:border-t-0 first:pt-0"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="hearing-label font-display">{role}</span>
                <span className="hearing-caption font-display">
                  {doc.filename} · {doc.pages} pg{showDebugUi ? ` · ${doc.model}` : ''}
                </span>
              </div>
              <StructuredBriefSummary analysis={doc.structuredBrief} fallback={doc.modelOutput} />
              {showDebugUi ? <ModelOutput body={doc.modelOutput} model={doc.model} /> : null}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function StructuredBriefSummary({
  analysis,
  fallback,
}: {
  analysis: HearingDocumentResult['structuredBrief']
  fallback: string
}) {
  if (!analysis) {
    return <p className="hearing-body">{fallback}</p>
  }
  return (
    <div className="flex flex-col gap-3 hearing-body">
      {analysis.summary ? <p>{analysis.summary}</p> : null}
      {analysis.strengths.length > 0 ? (
        <div>
          <p className="hearing-eyebrow">Strengths</p>
          <ul className="mt-1 list-disc pl-5">
            {analysis.strengths.map((item) => (
              <li key={`strength-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {analysis.weaknesses.length > 0 ? (
        <div>
          <p className="hearing-eyebrow">Weaknesses</p>
          <ul className="mt-1 list-disc pl-5">
            {analysis.weaknesses.map((item) => (
              <li key={`weakness-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function DoubleRule() {
  return (
    <span aria-hidden="true" className="my-1 flex flex-col gap-[3px]">
      <span className="block h-px bg-ink/35" />
      <span className="block h-px bg-ink/35" />
    </span>
  )
}
