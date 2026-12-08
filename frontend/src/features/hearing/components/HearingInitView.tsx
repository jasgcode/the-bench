import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@workos-inc/authkit-react'
import { useShallow } from 'zustand/react/shallow'
import { AccountAccessGate } from '../../../components/shared/AccountAccessGate'
import { TempLoginForm } from '../../../components/shared/TempLoginForm'
import { isTempAuth } from '../../../lib/auth-token'
import { useHistoryStore } from '../../../stores/historyStore'
import { useUserStore } from '../../../stores/userStore'
import { getAlphaHearingEntryPolicy, type AlphaHearingEntryPolicy } from '../hearingEntryPolicy'
import {
  useHearingSessionStore,
  usePrepareHearing,
  useStartHearing,
} from '../hooks/useHearingSession'
import {
  buildDefaultPanel,
  clampPanelInstructions,
  updatePanelAgentField,
  usePanelAgentCatalog,
  type EditableAgentField,
} from '../hooks/usePanelAgents'
import { HearingConfigPanel, type SessionLength } from './HearingConfigPanel'
import {
  DEFAULT_INTERRUPTION_DELAY_SEC,
  DEFAULT_OPENING_BLOCK_SEC,
  sessionLengthToSeconds,
} from '../sessionLength'
import {
  applyValues,
  benchValues,
  judgeSettingsPayload,
  rebaseTimers,
  resolveValues,
  type JudgeSettingValues,
} from '../benchSettings'
import { useJudgeInstructionCatalog } from '../hooks/useJudgeInstructions'
import type { BenchSettingsProps } from './BenchSettings'
import { useFeatureAvailability } from '../../../api/hooks/useFeatureAvailability'
import { BriefProcessingPanel } from './BriefProcessingPanel'
import { PreSessionAnalysisPanel } from './PreSessionAnalysisPanel'
import type { PanelAgent, QuestioningMode, UserRole } from '../types'
import { BriefsSection } from './BriefsSection'
import { BenchPromptEditor } from './BenchPromptEditor'
import { SetupStepHeader } from './SetupStepHeader'
import { Checkbox } from '../../../components/shared/Checkbox'
import { DisclosureIcon } from '../../../components/shared/icons'
import { DEFAULT_JUDGE_FACE_ID } from '../../courtroom-3d/avatar/judgeFaces'
import { parseManualSpeechTerms } from '../speechPhrases'
import { SpeechTermsField } from './SpeechTermsField'
import { JudgeFacePicker } from './JudgeFacePicker'
import { BenchVoicePicker } from './BenchVoicePicker'
import { useBenchVoices } from '../hooks/useBenchVoices'
import { useTranscriptionOptions } from '../hooks/useTranscriptionOptions'
import { TranscriberPicker } from './TranscriberPicker'
import type { Transcriber } from '../hooks/useHearingSession'
import { CourtPicker } from './CourtPicker'
import { GeneratedBriefCard } from './GeneratedBriefCard'
import { generatedBriefOf } from '../generatedBrief'
import { PresentationCoachOptIn } from '../../presentation-coach/PresentationCoachOptIn'

interface HearingInitViewProps {
  id: string
}

export function HearingInitView({ id }: HearingInitViewProps) {
  const entry = useHistoryStore((s) => s.byMode.hearing.find((e) => e.id === id))
  const markStarted = useHistoryStore((s) => s.markStarted)
  const patchSession = useHearingSessionStore((s) => s.patchSession)
  const prepareHearing = usePrepareHearing()
  const startHearing = useStartHearing()

  // The analysis lives on the session, not in this component. It used to be
  // local state, which the view swap to the live hearing destroyed -- so the
  // start mutation re-read both briefs purely to get it back.
  const prepared = useHearingSessionStore(
    useShallow((s) => {
      const session = s.sessions[id]
      return {
        plaintiff: session?.plaintiff?.structuredBrief ?? null,
        defense: session?.defense?.structuredBrief ?? null,
        isReviewing: session?.status === 'reviewing',
        statusMessage: session?.statusMessage ?? null,
        // A restored session carries the analysis but not the File objects a
        // browser cannot persist. Without this a reload during the review left
        // the record read and the hearing unstartable, asking for briefs it had
        // already analyzed.
        hasPlaintiffDocument: Boolean(session?.plaintiff),
        hasDefenseDocument: Boolean(session?.defense),
        // Raw references, not a derived object: useShallow compares by
        // identity, and a fresh object per read would re-render forever.
        plaintiffDocument: session?.plaintiff ?? null,
        defenseDocument: session?.defense ?? null,
      }
    }),
  )
  const generatedBrief = generatedBriefOf({
    plaintiff: prepared.plaintiffDocument,
    defense: prepared.defenseDocument,
  })

  // Auth is enforced by RequireAuth in WorkspaceShell; reading the WorkOS user
  // directly (not the one-tick-later userStore mirror) avoids a sign-in flash.
  // The temporary outage session has no WorkOS user, so the store mirror plus
  // the temp flag count as signed in too.
  const { user, signIn } = useAuth()
  const storeUser = useUserStore((s) => s.user)
  const signedIn = Boolean(user || (storeUser && isTempAuth()))

  const [plaintiffBrief, setPlaintiffBrief] = useState<File | null>(null)
  const [defenseBrief, setDefenseBrief] = useState<File | null>(null)
  const [judgeNote, setJudgeNote] = useState('')
  // Edits are held per judge and folded over the catalog during render. Keeping
  // the seated panel in state instead needs an effect to reseat it when the
  // catalog arrives, which the compiler lint rejects and which would drop the
  // user's prompts on any refetch.
  const [agentEdits, setAgentEdits] = useState<Record<string, Partial<PanelAgent>>>({})
  const agentCatalog = usePanelAgentCatalog()
  const defaultPanelAgents = useMemo(() => {
    if (!agentCatalog.data) return []
    return buildDefaultPanel(agentCatalog.data.agents, agentCatalog.data.default_panel_ids)
  }, [agentCatalog.data])
  const panelAgents = useMemo(
    () => defaultPanelAgents.map((agent) => ({ ...agent, ...agentEdits[agent.id] })),
    [defaultPanelAgents, agentEdits],
  )

  function editAgent(agentId: string, field: EditableAgentField, value: string) {
    setAgentEdits((current) => {
      const base = defaultPanelAgents.find((agent) => agent.id === agentId)
      if (!base) return current
      const edited = updatePanelAgentField(
        [{ ...base, ...current[agentId] }],
        agentId,
        field,
        value,
      )[0]!
      return { ...current, [agentId]: edited }
    })
  }

  function resetAgent(agentId: string) {
    setAgentEdits((current) => {
      const { [agentId]: _dropped, ...rest } = current
      return rest
    })
  }

  const [sessionLength, setSessionLength] = useState<SessionLength>('15min')
  const [questioningMode, setQuestioningMode] = useState<QuestioningMode>('full_accuracy')
  const [showDeliberation, setShowDeliberation] = useState(false)
  const [userRole, setUserRole] = useState<UserRole>('appellant')
  const [generateOpposingBrief, setGenerateOpposingBrief] = useState(false)

  // With one brief, the file follows counsel's side: plaintiff is the
  // appellant's slot, so switching role moves the upload rather than leaving
  // it in the slot The Bench is about to draft.
  function changeUserRole(role: UserRole) {
    if (generateOpposingBrief && role !== userRole) {
      const own = userRole === 'appellant' ? plaintiffBrief : defenseBrief
      setPlaintiffBrief(role === 'appellant' ? own : null)
      setDefenseBrief(role === 'appellee' ? own : null)
    }
    setUserRole(role)
  }

  function changeGenerateOpposingBrief(value: boolean) {
    // The other side's upload would be ignored, so drop it rather than keep a
    // file on screen that the hearing will not read.
    if (value) {
      if (userRole === 'appellant') setDefenseBrief(null)
      else setPlaintiffBrief(null)
    }
    setGenerateOpposingBrief(value)
  }
  const [interruptionDelaySec, setInterruptionDelaySec] = useState(DEFAULT_INTERRUPTION_DELAY_SEC)
  const [openingBlockSec, setOpeningBlockSec] = useState(DEFAULT_OPENING_BLOCK_SEC)

  // Judge instructions. Counsel's picks are held per setting and resolved
  // against the catalog during render, the same way agent edits are. Two
  // settings (first question timing, answer length) are shortcuts for the two
  // timers above, so they are read off those numbers instead of stored twice.
  const judgeCatalog = useJudgeInstructionCatalog().data ?? null
  const [judgeChoices, setJudgeChoices] = useState<JudgeSettingValues>({})
  const sessionSeconds = sessionLengthToSeconds(sessionLength)
  const benchTimers = { openingBlockSec, interruptionDelaySec }
  const judgeValues = judgeCatalog
    ? resolveValues(judgeCatalog, judgeChoices, benchTimers, sessionSeconds)
    : null
  const judgeSettings =
    judgeCatalog && judgeValues ? judgeSettingsPayload(judgeCatalog, judgeValues) : null

  function applyJudgeValues(values: JudgeSettingValues) {
    if (!judgeCatalog) return
    const next = applyValues(judgeCatalog, values, benchTimers, sessionSeconds)
    setJudgeChoices(next.chosen)
    setOpeningBlockSec(next.timers.openingBlockSec)
    setInterruptionDelaySec(next.timers.interruptionDelaySec)
  }

  // "Late" first-question timing is measured from the end of the argument, so
  // it has to move when the argument gets longer or shorter.
  function changeSessionLength(value: SessionLength) {
    if (judgeCatalog) {
      const timers = rebaseTimers(
        judgeCatalog,
        benchTimers,
        sessionSeconds,
        sessionLengthToSeconds(value),
      )
      setOpeningBlockSec(timers.openingBlockSec)
      setInterruptionDelaySec(timers.interruptionDelaySec)
    }
    setSessionLength(value)
  }

  const benchSettings: BenchSettingsProps | null =
    judgeCatalog && judgeValues
      ? {
          catalog: judgeCatalog,
          values: judgeValues,
          timers: benchTimers,
          onSettingChange: (settingId, optionIds) =>
            applyJudgeValues({ ...judgeValues, [settingId]: optionIds }),
          onBenchSelect: (benchId) => {
            const bench = judgeCatalog.benches.find((candidate) => candidate.id === benchId)
            if (bench) applyJudgeValues(benchValues(judgeCatalog, bench))
          },
        }
      : null
  // On by default: engines with an experimental path exercise it. Restored
  // hearings keep whatever they were created with (see fromHearingContent).
  const [kernelBackend, setKernelBackend] = useState(true)
  const [judgeFace, setJudgeFace] = useState(DEFAULT_JUDGE_FACE_ID)
  // Null is the standard voice. Another voice is opt-in, and only offered when
  // the server has one configured.
  const [benchVoice, setBenchVoice] = useState<string | null>(null)
  const benchVoices = useBenchVoices().data ?? []
  // Null is the standard transcriber (Azure). ElevenLabs is opt-in, and only
  // offered when the server holds its key.
  const [transcriber, setTranscriber] = useState<Transcriber | null>(null)
  const elevenlabsTranscription = useTranscriptionOptions().data?.elevenlabs ?? false
  // Undefined until counsel picks one: the server's default court applies.
  const [court, setCourt] = useState<string | undefined>(undefined)
  const [speechTermsText, setSpeechTermsText] = useState('')
  const features = useFeatureAvailability()
  const showDebugOptions = features.data?.debug_ui ?? import.meta.env.DEV
  const [includeBriefAnalysis, setIncludeBriefAnalysis] = useState(true)
  const [acceptedAlphaPolicy, setAcceptedAlphaPolicy] = useState(false)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [skipAnalysisReview, setSkipAnalysisReview] = useState(false)

  const entryPolicy = getAlphaHearingEntryPolicy({
    hasPlaintiffBrief: plaintiffBrief !== null || prepared.hasPlaintiffDocument,
    hasDefenseBrief: defenseBrief !== null || prepared.hasDefenseDocument,
    acceptedAlphaPolicy,
    isPending: prepareHearing.isPending || startHearing.isPending,
    generateOpposingBrief,
    userRole,
  })
  const canBegin = entryPolicy.kind === 'ready'
  const setupSummary = [
    generateOpposingBrief
      ? 'Your brief + AI-generated opposing brief'
      : plaintiffBrief && defenseBrief
        ? 'Both briefs'
        : 'Briefs',
    userRole === 'appellant' ? 'Appellant' : 'Appellee',
    sessionLength.replace('min', ' min'),
  ].join(' · ')
  const awaitingReview = prepared.isReviewing && includeBriefAnalysis && !skipAnalysisReview
  // The form folds the moment the session is being created, not just once the
  // analysis lands. Leaving four expanded steps on screen while the briefs are
  // read invites edits that the run has already taken.
  const formFolded = awaitingReview || prepareHearing.isPending
  const pendingBriefs: [string, string] | null = prepareHearing.variables
    ? [
        prepareHearing.variables.plaintiffBrief?.name ?? "Appellant's brief · AI-generated",
        prepareHearing.variables.defenseBrief?.name ?? "Appellee's brief · AI-generated",
      ]
    : null
  const draftingPending = Boolean(prepareHearing.variables?.generateOpposingBrief)
  const entryStatusMessage = getEntryStatusMessage({
    policy: entryPolicy,
    awaitingReview,
    pendingBriefs,
    generateOpposingBrief,
  })

  /**
   * One control, two phases. Reading the record and opening the hearing used to
   * be the same button doing different things on consecutive clicks, which is
   * why the first click on "Begin hearing" never began anything.
   */
  async function handleBegin() {
    if (!canBegin) return
    const ownBrief = userRole === 'appellant' ? plaintiffBrief : defenseBrief
    const briefsInHand = generateOpposingBrief
      ? ownBrief !== null
      : plaintiffBrief !== null && defenseBrief !== null
    if (!prepared.isReviewing && !briefsInHand) return

    if (!prepared.isReviewing) {
      setAnalysisError(null)
      try {
        await prepareHearing.mutateAsync({
          id,
          // Checked above; the side The Bench drafts is the only one left null.
          plaintiffBrief,
          defenseBrief,
          generateOpposingBrief,
          title: entry?.title ?? 'Untitled hearing',
          judgeNote: judgeNote.trim(),
          panelAgents,
          sessionLength,
          questioningMode,
          showDeliberation,
          includeBriefAnalysis,
          courtMode: 'appellate_oral',
          userRole,
          interruptionDelaySec,
          openingBlockSec,
          judgeSettings,
          kernelBackend,
          judgeFace,
          benchVoice,
          transcriber,
          speechTerms: parseManualSpeechTerms(speechTermsText),
          court,
        })
      } catch (error) {
        // Say so rather than silently starting a hearing on an unread record.
        // The backend now names what it could not read — a corrupt or
        // unsupported file is something counsel can fix by re-exporting, and
        // swallowing that sentence left them with only a browser CORS error.
        const reason = error instanceof Error ? error.message.trim() : ''
        // Nothing was read, so there is no hearing to start yet: the way on is
        // another read, with a fixed file or both briefs uploaded.
        setAnalysisError(
          `${reason || 'The briefs could not be analyzed.'} Read the record again, or replace the brief.`,
        )
        return
      }
      // Nothing to review: go straight through rather than parking the user on
      // a panel they asked not to see.
      if (!includeBriefAnalysis) await openHearing()
      return
    }

    await openHearing()
  }

  async function openHearing(skipReview = false) {
    if (!canBegin) return
    if (skipReview) setSkipAnalysisReview(true)

    // The session was written when the record was read. Anything changed while
    // reviewing the analysis -- the panel instructions, a judge override, the
    // role, the clock -- would otherwise be silently dropped, because starting
    // no longer rebuilds the session from this form.
    patchSession(id, {
      judgeNote: judgeNote.trim(),
      panelAgents,
      sessionLength,
      questioningMode,
      showDeliberation,
      userRole,
      interruptionDelaySec,
      openingBlockSec,
      judgeSettings,
      kernelBackend,
      judgeFace,
      benchVoice,
      transcriber,
      speechTerms: parseManualSpeechTerms(speechTermsText),
      court,
      includeBriefAnalysis: includeBriefAnalysis && !skipReview && !skipAnalysisReview,
    })

    // Only now does the workspace swap to the live view: a failed analysis
    // leaves the user on this form with their inputs intact.
    markStarted('hearing', id)
    try {
      await startHearing.mutateAsync({ id, sessionLength })
    } catch {
      // The mutation surfaces the failure as an error stage in the live pipeline.
    }
  }

  // Track the latest input state in a ref so the unmount cleanup sees fresh
  // values (useEffect cleanups close over stale state otherwise).
  const dataRef = useRef({ plaintiffBrief, defenseBrief, judgeNote })
  useEffect(() => {
    dataRef.current = { plaintiffBrief, defenseBrief, judgeNote }
  })

  // On unmount: if the user never touched the form and never clicked Begin
  // Hearing, drop the placeholder entry from the history store. Empty hearings
  // shouldn't pile up when users toggle into hearing mode and switch away.
  // The `settled` ref skips React StrictMode's dev-time mount/unmount/mount
  // cycle, only real navigations trigger cleanup.
  useEffect(() => {
    let settled = false
    const timer = setTimeout(() => {
      settled = true
    }, 60)
    return () => {
      clearTimeout(timer)
      if (!settled) return

      const data = dataRef.current
      const untouched =
        data.plaintiffBrief === null &&
        data.defenseBrief === null &&
        data.judgeNote.trim().length === 0
      if (!untouched) return

      const entry = useHistoryStore.getState().byMode.hearing.find((e) => e.id === id)
      if (entry && entry.started === false) {
        useHistoryStore.getState().remove('hearing', id)
      }
    }
  }, [id])

  if (!signedIn) {
    return <SignInPrompt onSignIn={() => signIn()} />
  }

  return (
    <AccountAccessGate>
      <div className="mx-auto flex max-w-5xl flex-col gap-7 py-8 sm:gap-8 sm:py-12">
        <header className="flex flex-col gap-3">
          <span className="hearing-eyebrow">Department · Hearing #{id.slice(0, 8)}</span>
          <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
            {awaitingReview
              ? 'The record is before us'
              : prepareHearing.isPending
                ? 'Reading the record'
                : 'Set the matter before us'}
          </h1>
          <DoubleRule />
          <p className="hearing-body max-w-xl">
            {awaitingReview
              ? 'This is what the bench took from each brief. Begin argument when you are ready, or reopen the setup below to change anything.'
              : prepareHearing.isPending
                ? draftingPending
                  ? 'The Bench is reading your brief, then drafting the other side from it. This takes a minute or two.'
                  : 'The Bench is reading both briefs. The summaries appear here when it finishes.'
                : 'Add both briefs, or only yours, and choose how the session runs. Nothing goes live until you read the record and begin argument.'}
          </p>
        </header>

        {/* Once the record is read the review is the point of the page, so it
            comes first and the form folds into a disclosure. It used to be
            appended below every step, which put it two thousand pixels under
            the fold -- the click appeared to do nothing. */}
        {prepareHearing.isPending ? (
          <BriefProcessingPanel
            briefs={pendingBriefs}
            progress={draftingPending ? prepared.statusMessage : null}
          />
        ) : null}

        {awaitingReview ? (
          <PreSessionAnalysisPanel
            plaintiff={prepared.plaintiff}
            defense={prepared.defense}
            canStart={canBegin}
            onStartWithoutAnalysis={() => void openHearing(true)}
            generatedSide={
              generatedBrief
                ? generatedBrief.role === 'appellant'
                  ? 'plaintiff'
                  : 'defense'
                : null
            }
          />
        ) : null}

        {/* Counsel argues against this, so it is readable before argument
            begins, not only summarised. */}
        {prepared.isReviewing && generatedBrief ? (
          <GeneratedBriefCard document={generatedBrief.document} role={generatedBrief.role} />
        ) : null}

        {formFolded ? (
          <details className="group/setup overflow-hidden rounded-lg border border-border bg-bg">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 transition-colors hover:bg-rail/40">
              <span className="hearing-eyebrow flex-1">Setup</span>
              <span className="hearing-caption">{setupSummary}</span>
              <span className="flex shrink-0 text-muted transition-transform duration-200 group-open/setup:rotate-180">
                <DisclosureIcon />
              </span>
            </summary>
            <div className="flex flex-col gap-7 border-t border-border p-5 sm:gap-8">
              <BriefsSection
                plaintiff={plaintiffBrief}
                defense={defenseBrief}
                onPlaintiff={setPlaintiffBrief}
                onDefense={setDefenseBrief}
                includeBriefAnalysis={includeBriefAnalysis}
                onIncludeBriefAnalysisChange={setIncludeBriefAnalysis}
                generateOpposingBrief={generateOpposingBrief}
                onGenerateOpposingBriefChange={changeGenerateOpposingBrief}
                userRole={userRole}
                onUserRoleChange={changeUserRole}
              />

              <HearingConfigPanel
                sessionLength={sessionLength}
                onSessionLengthChange={changeSessionLength}
                questioningMode={questioningMode}
                onQuestioningModeChange={setQuestioningMode}
                showDeliberation={showDeliberation}
                onShowDeliberationChange={setShowDeliberation}
                userRole={userRole}
                onUserRoleChange={changeUserRole}
                interruptionDelaySec={interruptionDelaySec}
                openingBlockSec={openingBlockSec}
                onOpeningBlockSecChange={setOpeningBlockSec}
                showDebugOptions={showDebugOptions}
                onInterruptionDelaySecChange={setInterruptionDelaySec}
                kernelBackend={kernelBackend}
                onKernelBackendChange={setKernelBackend}
              />

              <BenchPromptEditor
                panelInstructions={judgeNote}
                onPanelInstructionsChange={(value) => setJudgeNote(clampPanelInstructions(value))}
                agents={panelAgents}
                baseAgents={defaultPanelAgents}
                onAgentFieldChange={editAgent}
                onAgentReset={resetAgent}
                benchSettings={benchSettings}
                isLoading={agentCatalog.isLoading}
                errorMessage={
                  agentCatalog.isError
                    ? agentCatalog.error instanceof Error
                      ? agentCatalog.error.message
                      : 'Could not load bench panel agents.'
                    : null
                }
              />

              <JudgeFacePicker value={judgeFace} onChange={setJudgeFace} />
              <BenchVoicePicker voices={benchVoices} value={benchVoice} onChange={setBenchVoice} />
              <CourtPicker value={court} onChange={setCourt} />

              <TranscriberPicker
                elevenlabsAvailable={elevenlabsTranscription}
                value={transcriber}
                onChange={setTranscriber}
              />
              <SpeechTermsField value={speechTermsText} onChange={setSpeechTermsText} />
              <PresentationCoachOptIn hearingId={id} />

              <section className="flex flex-col gap-3">
                <SetupStepHeader
                  step="4"
                  title="Acknowledge the alpha terms"
                  summary={acceptedAlphaPolicy ? 'Accepted' : 'Required'}
                />
                {/* The accent tracks the checkbox. It used to sit in warning colours
                whether or not the box was ticked, which read as an error on a
                step the user had already satisfied. */}
                <label
                  data-accepted={acceptedAlphaPolicy ? 'true' : 'false'}
                  className="
                hearing-body-secondary flex gap-3 rounded-lg border border-l-4 px-4 py-4
                border-warning bg-warning-soft
                data-[accepted=true]:border-border data-[accepted=true]:border-l-success
                data-[accepted=true]:bg-bg
              "
                >
                  <Checkbox
                    checked={acceptedAlphaPolicy}
                    onChange={setAcceptedAlphaPolicy}
                    className="mt-1"
                  />
                  <span>
                    I will use only public, synthetic, or otherwise non-confidential material. I
                    understand this alpha may retain session content for up to seven days and is not
                    a system for legal advice or privileged client work.
                  </span>
                </label>
              </section>
            </div>
          </details>
        ) : (
          <>
            <BriefsSection
              plaintiff={plaintiffBrief}
              defense={defenseBrief}
              onPlaintiff={setPlaintiffBrief}
              onDefense={setDefenseBrief}
              includeBriefAnalysis={includeBriefAnalysis}
              onIncludeBriefAnalysisChange={setIncludeBriefAnalysis}
              generateOpposingBrief={generateOpposingBrief}
              onGenerateOpposingBriefChange={changeGenerateOpposingBrief}
              userRole={userRole}
              onUserRoleChange={changeUserRole}
            />

            <HearingConfigPanel
              sessionLength={sessionLength}
              onSessionLengthChange={changeSessionLength}
              questioningMode={questioningMode}
              onQuestioningModeChange={setQuestioningMode}
              showDeliberation={showDeliberation}
              onShowDeliberationChange={setShowDeliberation}
              userRole={userRole}
              onUserRoleChange={changeUserRole}
              interruptionDelaySec={interruptionDelaySec}
              openingBlockSec={openingBlockSec}
              onOpeningBlockSecChange={setOpeningBlockSec}
              showDebugOptions={showDebugOptions}
              onInterruptionDelaySecChange={setInterruptionDelaySec}
              kernelBackend={kernelBackend}
              onKernelBackendChange={setKernelBackend}
            />

            <BenchPromptEditor
              panelInstructions={judgeNote}
              onPanelInstructionsChange={(value) => setJudgeNote(clampPanelInstructions(value))}
              agents={panelAgents}
              baseAgents={defaultPanelAgents}
              onAgentFieldChange={editAgent}
              onAgentReset={resetAgent}
              benchSettings={benchSettings}
              isLoading={agentCatalog.isLoading}
              errorMessage={
                agentCatalog.isError
                  ? agentCatalog.error instanceof Error
                    ? agentCatalog.error.message
                    : 'Could not load bench panel agents.'
                  : null
              }
            />

            <JudgeFacePicker value={judgeFace} onChange={setJudgeFace} />
            <BenchVoicePicker voices={benchVoices} value={benchVoice} onChange={setBenchVoice} />
            <CourtPicker value={court} onChange={setCourt} />

            <TranscriberPicker
              elevenlabsAvailable={elevenlabsTranscription}
              value={transcriber}
              onChange={setTranscriber}
            />
            <SpeechTermsField value={speechTermsText} onChange={setSpeechTermsText} />
            <PresentationCoachOptIn hearingId={id} />

            <section className="flex flex-col gap-3">
              <SetupStepHeader
                step="4"
                title="Acknowledge the alpha terms"
                summary={acceptedAlphaPolicy ? 'Accepted' : 'Required'}
              />
              {/* The accent tracks the checkbox. It used to sit in warning colours
                whether or not the box was ticked, which read as an error on a
                step the user had already satisfied. */}
              <label
                data-accepted={acceptedAlphaPolicy ? 'true' : 'false'}
                className="
                hearing-body-secondary flex gap-3 rounded-lg border border-l-4 px-4 py-4
                border-warning bg-warning-soft
                data-[accepted=true]:border-border data-[accepted=true]:border-l-success
                data-[accepted=true]:bg-bg
              "
              >
                <Checkbox
                  checked={acceptedAlphaPolicy}
                  onChange={setAcceptedAlphaPolicy}
                  className="mt-1"
                />
                <span>
                  I will use only public, synthetic, or otherwise non-confidential material. I
                  understand this alpha may retain session content for up to seven days and is not a
                  system for legal advice or privileged client work.
                </span>
              </label>
            </section>
          </>
        )}

        {/* Not sticky. A sticky footer over a column taller than the viewport
            covers whatever sits at the bottom of the screen, which here was the
            step being filled in: it hid the review panel, then the judge
            fields, then the copy explaining the box above it. The page is
            around one and a half screens now, so the action sits at the end
            where it blocks nothing. */}
        <div className="flex flex-col gap-3 rounded-xl border border-ink/15 bg-bg p-4 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="hearing-body-secondary min-w-0 text-muted" aria-live="polite">
            {entryStatusMessage}
          </div>
          <button
            type="button"
            onClick={() => void handleBegin()}
            disabled={!canBegin}
            className="
            hearing-body inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg
            bg-ink px-5 py-2.5 font-medium tracking-[0.005em] text-bg
            shadow-sm transition hover:bg-purple-700 hover:shadow-md
            disabled:cursor-not-allowed disabled:border disabled:border-border disabled:bg-rail disabled:text-muted disabled:shadow-none
          "
          >
            {prepareHearing.isPending || startHearing.isPending ? <ButtonSpinner /> : null}
            {buttonLabel({
              analyzing: prepareHearing.isPending,
              pending: startHearing.isPending,
              reviewing: awaitingReview,
            })}
          </button>
          {analysisError && (
            <p className="hearing-body-secondary text-danger sm:basis-full">{analysisError}</p>
          )}
          {startHearing.isError && (
            <p className="hearing-body-secondary text-danger sm:basis-full">
              {startHearing.error instanceof Error
                ? startHearing.error.message
                : 'Backend setup failed.'}
            </p>
          )}
        </div>
      </div>
    </AccountAccessGate>
  )
}

/**
 * The button already has `gap-2`, so the spinner slots in ahead of the label
 * without shifting it. `animate-spin` is Tailwind's own utility and is disabled
 * under prefers-reduced-motion by the same reset that covers the rest of the page.
 */
function ButtonSpinner() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="animate-spin motion-reduce:animate-none"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" fill="none" opacity="0.3" />
      <path
        d="M14 8a6 6 0 0 0-6-6"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  )
}

function buttonLabel({
  analyzing,
  pending,
  reviewing,
}: {
  analyzing: boolean
  pending: boolean
  reviewing: boolean
}): string {
  if (analyzing) return 'Reading the briefs...'
  if (pending) return 'Opening the hearing...'
  // The label names the next step, so the button never claims to start a
  // hearing on a click that only reads the record.
  return reviewing ? 'Begin argument' : 'Read the record'
}

function getEntryStatusMessage({
  policy,
  pendingBriefs,
  awaitingReview,
  generateOpposingBrief,
}: {
  policy: AlphaHearingEntryPolicy
  pendingBriefs: [string, string] | null
  awaitingReview: boolean
  generateOpposingBrief: boolean
}): string {
  switch (policy.kind) {
    case 'ready':
      // The review now replaces the form rather than appearing under it, so
      // this no longer has to point the user somewhere off-screen.
      return awaitingReview
        ? 'The record is analyzed. Begin argument when you are ready.'
        : generateOpposingBrief
          ? "Everything is ready. Reading the record analyzes your brief and drafts the other side's."
          : 'Everything is ready. Reading the record analyzes both briefs.'
    case 'blocked':
      return `Still needed: ${policy.missing.join(', ')}.`
    case 'pending':
      return pendingBriefs
        ? `Preparing ${pendingBriefs[0]} and ${pendingBriefs[1]}`
        : 'Preparing the hearing'
    default: {
      const exhaustive: never = policy
      return exhaustive
    }
  }
}

function SignInPrompt({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-12">
      <header className="flex flex-col gap-3">
        <span className="hearing-eyebrow">Department · Hearing</span>
        <h1 className="font-display text-4xl leading-tight text-ink">Set the matter before us</h1>
        <DoubleRule />
        <p className="hearing-body max-w-xl">
          Upload both briefs and choose a judge before opening the session. The Bench will read the
          record and seat the bench accordingly.
        </p>
      </header>

      <div className="flex flex-col items-center gap-6 rounded-lg border border-ink/15 bg-bg p-10 text-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-purple-50 text-purple-700">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="9" r="3.5" stroke="currentColor" strokeWidth="1.5" fill="none" />
            <path
              d="M4 21c.9-3.2 3.8-5 8-5s7.1 1.8 8 5"
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <div className="flex flex-col gap-1">
          <span className="font-display text-lg text-ink">Sign in to begin a hearing</span>
          <span className="hearing-body-secondary text-muted">
            Create an account or sign in to access The Bench. Your sessions, briefs, and scoring
            history are saved to your account.
          </span>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          className="
            hearing-body inline-flex items-center gap-1.5 rounded-[6px]
            bg-ink px-5 py-2.5 tracking-[0.005em] text-bg
            transition-colors hover:bg-purple-700
          "
        >
          Sign in / Register
        </button>
        <div className="flex w-full max-w-xs items-center gap-3 text-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-ink/15" />
          <span className="font-display text-[10.5px] uppercase tracking-[0.14em]">or</span>
          <span className="h-px flex-1 bg-ink/15" />
        </div>
        <div className="w-full max-w-xs text-left">
          <TempLoginForm />
        </div>
      </div>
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
