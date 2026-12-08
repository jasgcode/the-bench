import { useId } from 'react'
import type { Transcriber } from '../hooks/useHearingSession'

interface TranscriberPickerProps {
  /** Whether the server can offer ElevenLabs. False hides the picker. */
  elevenlabsAvailable: boolean
  /** The chosen transcriber, or null for the standard one. */
  value: Transcriber | null
  onChange: (value: Transcriber | null) => void
}

const OPTIONS: { id: Transcriber | null; name: string; description: string }[] = [
  {
    id: null,
    name: 'Standard transcription',
    description: "The Bench's built-in speech recognition.",
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs Scribe',
    description: 'Often more accurate with names, citations and fast speech.',
  },
]

/**
 * Who turns counsel's spoken argument into text for the bench. Standard
 * unless the student opts in to ElevenLabs, which receives their voice. The
 * picker says so, because the standard transcriber does not send it there.
 */
export function TranscriberPicker({
  elevenlabsAvailable,
  value,
  onChange,
}: TranscriberPickerProps) {
  const name = useId()
  const legendId = useId()
  if (!elevenlabsAvailable) return null
  const selected = value === 'elevenlabs' ? value : null

  return (
    // Named by id: a legend only names its fieldset as a direct child, and
    // this one sits in a row with the current choice.
    <fieldset
      aria-labelledby={legendId}
      className="rounded-lg border border-ink/20 bg-bg px-4 py-3 shadow-sm"
    >
      <div className="flex items-baseline justify-between gap-3">
        <legend id={legendId} className="hearing-eyebrow">
          Transcribing your argument
        </legend>
        <span className="hearing-caption">
          {OPTIONS.find((option) => option.id === selected)?.name}
        </span>
      </div>
      <p className="hearing-body-secondary mt-1">
        What you say is turned into text for the bench to answer. Standard unless you choose
        otherwise.
      </p>

      <div className="mt-3 flex flex-col gap-2">
        {OPTIONS.map((option) => {
          const checked = option.id === selected
          return (
            <label
              key={option.id ?? 'standard'}
              data-checked={checked ? 'true' : 'false'}
              className="
                flex cursor-pointer items-start gap-3 rounded-md border border-border px-3 py-2
                transition hover:bg-rail/40
                data-[checked=true]:border-purple-600 data-[checked=true]:bg-purple-50
                has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-purple-600
              "
            >
              <input
                type="radio"
                name={name}
                checked={checked}
                onChange={() => onChange(option.id)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="
                  mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border
                  border-ink/40 peer-checked:border-purple-600
                  after:h-2 after:w-2 after:rounded-full after:bg-purple-600 after:opacity-0
                  peer-checked:after:opacity-100
                "
              />
              <span className="min-w-0">
                <span className="hearing-label block font-display">{option.name}</span>
                <span className="hearing-body-secondary block text-muted">
                  {option.description}
                </span>
              </span>
            </label>
          )
        })}
      </div>

      <p className="hearing-caption mt-3">
        ElevenLabs is a separate company. If you choose it, your microphone audio is sent to
        ElevenLabs while you speak. If it is unavailable during your hearing, the standard
        transcription takes over.
      </p>
    </fieldset>
  )
}
