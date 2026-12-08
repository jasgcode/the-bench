import { useRef, useState } from 'react'
import { derivePresentationMetrics } from './analysis/metrics'
import { summarizePresentation, type CoachNote } from './analysis/summary'
import type { CoachResult } from './coachStore'
import type { Moment, Share } from './types'

/** Lead-in before a moment, so the replay shows what led up to it. */
const SEEK_LEAD_IN_SEC = 1.5

function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function formatShare(value: Share): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(0)} MB`
    : `${Math.ceil(bytes / 1024)} KB`
}

function downloadName(result: CoachResult): string {
  const extension = result.mimeType.includes('mp4') ? 'mp4' : 'webm'
  const date = new Date().toISOString().slice(0, 10)
  return `the-bench-presentation-${date}.${extension}`
}

/**
 * MediaRecorder WebM files carry no duration, so the browser reports
 * Infinity and the scrubber cannot seek. Asking for a far-off time makes it
 * scan to the end and learn the length; then rewind. A seek requested while
 * that scan runs would cancel it, so it waits here and the rewind lands on it.
 */
const pendingSeek = new WeakMap<HTMLVideoElement, number>()

function primeDuration(video: HTMLVideoElement) {
  if (video.dataset.primed) return
  video.dataset.primed = 'true'
  const fix = () => {
    if (video.duration !== Infinity) return
    const rewind = () => {
      if (video.duration === Infinity) return
      video.removeEventListener('durationchange', rewind)
      const target = pendingSeek.get(video)
      pendingSeek.delete(video)
      video.currentTime = target ?? 0
      if (target !== undefined) void video.play().catch(() => undefined)
    }
    video.addEventListener('durationchange', rewind)
    video.currentTime = Number.MAX_SAFE_INTEGER
  }
  video.addEventListener('loadedmetadata', fix, { once: true })
}

/** Seek now, or once the duration scan settles if it has not yet. */
function seekWhenReady(video: HTMLVideoElement, seconds: number) {
  if (!Number.isFinite(video.duration)) {
    pendingSeek.set(video, seconds)
    return
  }
  video.currentTime = seconds
  void video.play().catch(() => undefined)
}

export function PresentationReview({
  result,
  onDiscard,
}: {
  result: CoachResult
  onDiscard: () => void
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const metrics = derivePresentationMetrics(result.samples, result.floor, result.durationMs)
  const notes = result.analysis === 'unavailable' ? [] : summarizePresentation(metrics)

  const seek = (moment: Moment) => {
    const video = videoRef.current
    if (!video) return
    seekWhenReady(video, Math.max(0, moment.t / 1000 - SEEK_LEAD_IN_SEC))
    video.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <video
          ref={(element) => {
            videoRef.current = element
            if (element) primeDuration(element)
          }}
          src={result.url}
          controls
          playsInline
          preload="metadata"
          aria-label="Your recorded presentation"
          className="aspect-[4/3] w-full max-w-xl rounded-md border border-border bg-ink"
        />
        <p className="hearing-caption">
          {formatClock(result.durationMs)} recorded · {formatSize(result.sizeBytes)} · shown as the
          bench sees you
          {result.stoppedReason === 'limit' ? ' · stopped at the recording limit' : ''}
        </p>
      </div>

      {result.analysis === 'unavailable' ? (
        <p className="hearing-body-secondary">
          On-device analysis did not run for this recording, so there are no notes. You can still
          replay and download it.
        </p>
      ) : (
        <>
          <MetricGrid metrics={metrics} />
          <NotesList notes={notes} />
          <MomentsList moments={metrics.moments} onSeek={seek} />
          <p className="hearing-caption">
            These are estimates from a face and body landmark model running in your browser.
            Lighting, glasses, a second monitor, or a camera off to one side all throw them off.
            Treat them as pointers for what to rewatch, not as a grade.
            {result.analysis === 'partial'
              ? ' Analysis stopped partway through, so the later part of the recording is not covered.'
              : ''}
          </p>
        </>
      )}

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <p className="hearing-body-secondary">
          This recording exists only in this browser tab. It was never uploaded, and it is gone when
          you close or refresh the tab unless you download it.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href={result.url}
            download={downloadName(result)}
            className="hearing-body inline-flex items-center rounded-lg bg-ink px-4 py-2 font-medium text-bg transition hover:bg-purple-700"
          >
            Download recording
          </a>
          {confirmingDiscard ? (
            <>
              <button
                type="button"
                onClick={onDiscard}
                className="hearing-body rounded-lg border border-danger px-4 py-2 font-medium text-danger transition hover:bg-danger-soft"
              >
                Delete it now
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDiscard(false)}
                className="hearing-body rounded-lg px-4 py-2 text-muted hover:text-ink"
              >
                Keep it
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDiscard(true)}
              className="hearing-body rounded-lg border border-border px-4 py-2 font-medium transition hover:border-danger hover:text-danger"
            >
              Discard recording
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function MetricGrid({ metrics }: { metrics: ReturnType<typeof derivePresentationMetrics> }) {
  // Only what was measured: a tile reading "—" says nothing a student can use.
  const tiles = [
    { label: 'Facing the camera while arguing', value: metrics.camera.whileSpeaking },
    { label: 'Facing the camera while judges spoke', value: metrics.camera.whileListening },
    {
      label: 'Facing the camera overall',
      value:
        metrics.camera.whileSpeaking === null && metrics.camera.whileListening === null
          ? metrics.camera.overall
          : null,
    },
    { label: 'Face in frame', value: metrics.faceVisible },
    { label: 'Shoulders level', value: metrics.posture.shouldersLevel },
  ]
    .filter((tile) => tile.value !== null)
    .map((tile) => ({ label: tile.label, value: formatShare(tile.value) }))
  if (metrics.listeningMs >= 20000) {
    tiles.push({ label: 'Nods while judges spoke', value: String(metrics.nods.whileListening) })
  }
  if (metrics.gestures.burstsPerMinute !== null) {
    tiles.push({
      label: 'Gestures per minute of argument',
      value: String(Math.round(metrics.gestures.burstsPerMinute)),
    })
  }
  if (tiles.length === 0) return null
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-md border border-border px-3 py-2">
          <dt className="hearing-caption">{tile.label}</dt>
          <dd className="font-display text-xl text-ink">{tile.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const TONE_DOT = {
  positive: 'bg-success',
  neutral: 'bg-purple-500',
  improve: 'bg-warning',
} as const

function NotesList({ notes }: { notes: CoachNote[] }) {
  if (notes.length === 0) return null
  return (
    <ul className="flex flex-col gap-2">
      {notes.map((note) => (
        <li key={note.id} className="hearing-body flex gap-3">
          <span
            aria-hidden="true"
            className={`mt-2 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[note.tone]}`}
          />
          <span>{note.text}</span>
        </li>
      ))}
    </ul>
  )
}

function MomentsList({ moments, onSeek }: { moments: Moment[]; onSeek: (m: Moment) => void }) {
  if (moments.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <h3 className="hearing-eyebrow">Moments to rewatch</h3>
      <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
        {moments.map((moment) => (
          <li key={`${moment.kind}-${moment.t}`}>
            <button
              type="button"
              onClick={() => onSeek(moment)}
              className="flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-rail/50"
            >
              <span className="font-mono text-sm text-muted tabular-nums">
                {formatClock(moment.t)}
              </span>
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[moment.tone]}`}
              />
              <span className="hearing-body-secondary min-w-0 flex-1">
                {moment.label}
                {moment.durationMs >= 2000 ? ` (${Math.round(moment.durationMs / 1000)} s)` : ''}
              </span>
              <span className="hearing-caption">Play</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
