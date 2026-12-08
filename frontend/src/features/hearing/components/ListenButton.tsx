interface ListenButtonProps {
  recording: boolean
  canRecord: boolean
  onStart: () => void
  onStop: () => void
}

/** Counsel's one control during argument: open or close the microphone. */
export function ListenButton({ recording, canRecord, onStart, onStop }: ListenButtonProps) {
  return (
    <button
      type="button"
      disabled={!canRecord && !recording}
      aria-pressed={recording}
      onClick={recording ? onStop : onStart}
      className="
        hearing-badge inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-purple-700
        bg-purple-700 px-4 text-bg shadow-sm transition
        hover:bg-purple-600 hover:shadow-md
        disabled:cursor-not-allowed disabled:border disabled:border-border disabled:bg-rail disabled:text-muted disabled:shadow-none
        data-[recording=true]:border-danger data-[recording=true]:bg-danger data-[recording=true]:text-on-danger
      "
      data-recording={recording ? 'true' : 'false'}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full border border-current data-[recording=true]:animate-pulse data-[recording=true]:bg-current"
        data-recording={recording ? 'true' : 'false'}
      />
      {recording ? 'Stop listening' : 'Start listening'}
    </button>
  )
}
