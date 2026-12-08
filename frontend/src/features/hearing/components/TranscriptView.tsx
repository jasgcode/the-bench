import { useCallback, useEffect, useRef } from 'react'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import type { HearingLiveStatus } from '../hooks/useHearingLiveLoop'
import type { Speaker, Turn } from '../types'
import { ListenButton } from './ListenButton'

// Below this many turns the plain <ol> (with its tuned auto-scroll) is cheap and
// is left untouched. Past it, switch to a virtualized list so the DOM node count
// stays bounded over a long hearing regardless of transcript length.
const VIRTUALIZE_THRESHOLD = 60

const SPEAKER_BADGE: Record<Speaker, { initials: string; tint: string }> = {
  judge: { initials: 'J', tint: 'bg-ink text-bg' },
  plaintiff: { initials: 'Y', tint: 'bg-purple-50 text-purple-700' },
  defense: { initials: 'O', tint: 'bg-bg text-ink' },
  witness: { initials: 'W', tint: 'bg-purple-100 text-purple-700' },
  clerk: { initials: 'C', tint: 'bg-bg text-muted' },
}

interface TranscriptViewProps {
  turns: Turn[]
  liveStatus: HearingLiveStatus
  liveMessage: string
  interimTranscript: string
  recording: boolean
  canRecord: boolean
  onStartRecording: () => void
  onStopRecording: () => void
  /**
   * Render the status footer and the listen button. Off when the hearing stage
   * carries them, so counsel never sees two microphone buttons.
   */
  controls?: boolean
}

export function TranscriptView({
  turns,
  liveStatus,
  liveMessage,
  interimTranscript,
  recording,
  canRecord,
  onStartRecording,
  onStopRecording,
  controls = true,
}: TranscriptViewProps) {
  const listRef = useRef<HTMLOListElement | null>(null)
  // Follow mode: stay pinned to the newest turn unless the user scrolls up to
  // read earlier history (following resumes once they return to the bottom).
  const pinnedToBottomRef = useRef(true)
  // Virtualized path (long transcripts): Virtuoso's own follow handles pinning.
  const virtuosoRef = useRef<VirtuosoHandle | null>(null)
  const virtualized = turns.length > VIRTUALIZE_THRESHOLD
  const livePresentation = LIVE_PRESENTATION[liveStatus]
  // The empty panel already shows the reason in full for the states that have
  // no canned copy. Repeating it in the footer only produced a truncated second
  // copy of the same sentence.
  const panelShowsReason = turns.length === 0 && livePresentation.emptyMessage === null

  const scrollToBottom = useCallback(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  // Auto-scroll as new transcript turns arrive (and when a restored transcript
  // first populates on resume), as long as the user is following the bottom.
  useEffect(() => {
    if (pinnedToBottomRef.current) scrollToBottom()
  }, [turns.length, scrollToBottom])

  // Snap to the bottom when the hearing starts or resumes recording (both the
  // plain <ol> path and the virtualized path).
  useEffect(() => {
    if (!recording) return
    pinnedToBottomRef.current = true
    scrollToBottom()
    if (turns.length > 0) {
      virtuosoRef.current?.scrollToIndex({ index: turns.length - 1, align: 'end' })
    }
  }, [recording, scrollToBottom, turns.length])

  function handleTranscriptScroll() {
    const el = listRef.current
    if (!el) return
    pinnedToBottomRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 50
  }

  return (
    <section
      aria-label="Transcript"
      data-live-status={liveStatus}
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-bg shadow-sm data-[live-status=recording]:border-purple-500"
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6">
        <div className="flex items-baseline gap-3">
          <span className="hearing-eyebrow">Transcript</span>
          <span
            className={`hearing-caption flex items-center gap-1.5 ${livePresentation.textClass}`}
            aria-live="polite"
          >
            <span className="relative flex h-1.5 w-1.5">
              {livePresentation.pulse && (
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${livePresentation.dotClass}`}
                />
              )}
              <span
                className={`relative inline-flex h-1.5 w-1.5 rounded-full ${livePresentation.dotClass}`}
              />
            </span>
            {livePresentation.label}
          </span>
        </div>
      </header>

      <div className="relative">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-bg to-transparent"
        />
        {turns.length === 0 ? (
          <div className="flex min-h-48 flex-col items-center justify-center px-6 py-10 text-center">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-purple-50 text-purple-700">
              <TranscriptIcon />
            </span>
            <p className="mt-3 font-display text-base text-ink">{livePresentation.emptyHeading}</p>
            <p className="hearing-body-secondary mt-1 max-w-md text-muted">
              {livePresentation.emptyMessage ?? liveMessage}
            </p>
          </div>
        ) : virtualized ? (
          <Virtuoso
            ref={virtuosoRef}
            data={turns}
            style={{ height: '28rem' }}
            className="overflow-y-auto"
            initialTopMostItemIndex={turns.length - 1}
            followOutput={(isAtBottom) => (isAtBottom ? 'auto' : false)}
            computeItemKey={(_index, turn) => turn.id}
            itemContent={(_index, turn) => (
              <div className="border-t border-border/60">
                <TurnRow turn={turn} />
              </div>
            )}
          />
        ) : (
          <ol
            ref={listRef}
            onScroll={handleTranscriptScroll}
            className="flex max-h-[28rem] flex-col divide-y divide-border/60 overflow-y-auto"
          >
            {turns.map((turn) => (
              <li key={turn.id}>
                <TurnRow turn={turn} />
              </li>
            ))}
          </ol>
        )}
      </div>

      {controls ? (
        <footer className="border-t border-border bg-rail/40 px-4 py-4 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              {panelShowsReason ? null : (
                <>
                  <span className="hearing-eyebrow text-ink">Session status</span>
                  <p className="hearing-body-secondary mt-0.5 text-muted sm:truncate">
                    {liveMessage}
                  </p>
                </>
              )}
              {interimTranscript && (
                <p className="hearing-body-secondary mt-1 max-w-xl italic text-text">
                  {interimTranscript}
                </p>
              )}
            </div>
            <ListenButton
              recording={recording}
              canRecord={canRecord}
              onStart={onStartRecording}
              onStop={onStopRecording}
            />
          </div>
        </footer>
      ) : null}
    </section>
  )
}

function TurnRow({ turn }: { turn: Turn }) {
  const badge = SPEAKER_BADGE[turn.speaker]
  return (
    <article className="flex gap-4 px-6 py-4">
      <span
        aria-hidden="true"
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink/15 ${badge.tint} text-xs font-medium tracking-[0.04em]`}
      >
        {badge.initials}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="hearing-caption font-display tracking-[0.04em] text-ink">
            {turn.role}
          </span>
          <span className="hearing-caption font-mono tabular-nums">{turn.time}</span>
        </div>
        <p className="hearing-body mt-1">{turn.text}</p>
      </div>
    </article>
  )
}

const LIVE_PRESENTATION = {
  connecting: {
    label: 'Connecting',
    dotClass: 'bg-purple-500',
    textClass: 'text-muted',
    pulse: true,
    emptyHeading: 'Opening the live session',
    emptyMessage: 'The Bench is opening the secure live connection. This usually takes a moment.',
  },
  ready: {
    label: 'Ready',
    dotClass: 'bg-success',
    textClass: 'text-success',
    pulse: false,
    emptyHeading: 'Ready for the first exchange',
    emptyMessage:
      'Select Start listening when you are ready to argue. Your final speech will appear here.',
  },
  recording: {
    label: 'Listening',
    dotClass: 'bg-danger',
    textClass: 'text-danger',
    pulse: true,
    emptyHeading: 'The court is listening',
    emptyMessage: 'Begin speaking. Your words will appear after each phrase is recognized.',
  },
  error: {
    label: 'Needs attention',
    dotClass: 'bg-danger',
    textClass: 'text-danger',
    pulse: false,
    emptyHeading: 'The live session needs attention',
    // Null so the panel shows the actual reason instead of a third restatement
    // of "needs attention" with a pointer to go look somewhere else.
    emptyMessage: null,
  },
  ended: {
    label: 'Ended',
    dotClass: 'bg-muted',
    textClass: 'text-muted',
    pulse: false,
    emptyHeading: 'The hearing has ended',
    emptyMessage: null,
  },
  disconnected: {
    label: 'Offline',
    dotClass: 'bg-muted',
    textClass: 'text-muted',
    pulse: false,
    emptyHeading: 'The live session is offline',
    emptyMessage: null,
  },
} satisfies Record<
  HearingLiveStatus,
  {
    label: string
    dotClass: string
    textClass: string
    pulse: boolean
    emptyHeading: string
    emptyMessage: string | null
  }
>

function TranscriptIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M5 4.5h10M5 8h10M5 11.5h6M4 16l2.5-2H15a1 1 0 0 0 1-1V3.5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1V16Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
