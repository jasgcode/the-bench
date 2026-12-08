import { useEffect, useRef } from 'react'
import { useCoachStore } from './coachStore'
import { PresentationReview } from './PresentationReview'
import type { AnalysisPhase, RecorderSnapshot } from './recorder'
import type { FloorState } from './types'
import { useBenchAudioPlaying, usePresentationRecorder } from './usePresentationRecorder'

interface PresentationCoachPanelProps {
  hearingId: string
  /** Counsel's microphone is open: the closest signal the browser has to "counsel has the floor". */
  counselMicOpen: boolean
}

/**
 * The live hearing's camera card and, once a recording is finished, its
 * review. Renders nothing for a hearing that did not opt in at setup.
 */
export function PresentationCoachPanel({ hearingId, counselMicOpen }: PresentationCoachPanelProps) {
  const optedIn = useCoachStore((s) => Boolean(s.optedIn[hearingId]))
  const result = useCoachStore((s) => s.results[hearingId])
  if (!optedIn && !result) return null
  return (
    <CoachCard hearingId={hearingId} counselMicOpen={counselMicOpen} hasResult={Boolean(result)} />
  )
}

function CoachCard({
  hearingId,
  counselMicOpen,
  hasResult,
}: PresentationCoachPanelProps & { hasResult: boolean }) {
  const benchSpeaking = useBenchAudioPlaying()
  // The bench's voice wins: counsel's mic stays open while a judge asks.
  const floor: FloorState = benchSpeaking ? 'bench' : counselMicOpen ? 'counsel' : 'idle'
  const { recorder, snapshot } = usePresentationRecorder(hearingId, floor)
  const result = useCoachStore((s) => s.results[hearingId])
  const discardResult = useCoachStore((s) => s.discardResult)

  // Start with the argument: the first time counsel opens the mic in this
  // view, if there is no recording yet. Opted in at setup is the consent.
  const autoStarted = useRef(false)
  useEffect(() => {
    if (!counselMicOpen || autoStarted.current || hasResult) return
    autoStarted.current = true
    void recorder.start()
  }, [counselMicOpen, hasResult, recorder])

  const live = snapshot.phase === 'recording' || snapshot.phase === 'starting'

  return (
    <section
      aria-labelledby={`presentation-coach-${hearingId}`}
      className="flex flex-col gap-4 rounded-lg border border-border bg-bg p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`presentation-coach-${hearingId}`} className="hearing-eyebrow">
          Presentation coach
        </h2>
        <StatusBadge snapshot={snapshot} />
      </div>

      {live || snapshot.phase === 'stopping' ? (
        <LiveCamera snapshot={snapshot} onFinish={() => recorder.stop()} />
      ) : result ? (
        <PresentationReview
          result={result}
          onDiscard={() => {
            discardResult(hearingId)
          }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {snapshot.phase === 'error' ? (
            <p role="alert" className="hearing-body-secondary text-danger">
              {snapshot.error}
            </p>
          ) : (
            <p className="hearing-body-secondary">
              Your camera turns on when you start arguing. The video is recorded and analysed in
              this browser only.
            </p>
          )}
          <div>
            <button
              type="button"
              onClick={() => void recorder.start()}
              className="hearing-body rounded-lg border border-border px-4 py-2 font-medium transition hover:border-purple-600 hover:text-purple-700"
            >
              {snapshot.phase === 'error' ? 'Try the camera again' : 'Start camera now'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

const ANALYSIS_COPY: Record<AnalysisPhase, string> = {
  idle: '',
  loading: 'Loading the on-device model. Recording has already started.',
  running: 'Analysing on this device.',
  reduced:
    'Analysing on this device at a lighter setting to keep the hearing smooth. Gestures and posture are not measured.',
  unavailable:
    'On-device analysis is not available in this browser, so there will be no notes. The recording still works.',
}

function LiveCamera({ snapshot, onFinish }: { snapshot: RecorderSnapshot; onFinish: () => void }) {
  const { stream } = snapshot
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <video
        ref={(element) => {
          if (element && element.srcObject !== stream) element.srcObject = stream
        }}
        autoPlay
        muted
        playsInline
        aria-label="Your camera preview"
        // Mirrored like a mirror: this is the preview, not the recording.
        className="aspect-[4/3] w-full max-w-48 -scale-x-100 rounded-md border border-border bg-rail object-cover"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="hearing-body-secondary">
          {snapshot.phase === 'starting'
            ? 'Waiting for camera permission…'
            : 'Recording. The video stays in this browser and is never uploaded.'}
        </p>
        {snapshot.phase === 'recording' && snapshot.analysis !== 'idle' ? (
          <p className="hearing-caption">{ANALYSIS_COPY[snapshot.analysis]}</p>
        ) : null}
        <div>
          <button
            type="button"
            onClick={onFinish}
            disabled={snapshot.phase !== 'recording'}
            className="hearing-body rounded-lg bg-ink px-4 py-2 font-medium text-bg transition hover:bg-purple-700 disabled:cursor-not-allowed disabled:bg-rail disabled:text-muted"
          >
            {snapshot.phase === 'stopping' ? 'Finishing…' : 'Finish and review'}
          </button>
        </div>
      </div>
    </div>
  )
}

function StatusBadge({ snapshot }: { snapshot: RecorderSnapshot }) {
  if (snapshot.phase !== 'recording') return null
  return (
    <span className="hearing-badge inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-1 text-danger">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-danger" />
      </span>
      Camera on · stays on this device
    </span>
  )
}
