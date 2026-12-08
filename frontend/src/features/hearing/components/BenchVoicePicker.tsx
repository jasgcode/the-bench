import { useId } from 'react'

export interface BenchVoiceOption {
  id: string
  name: string
  description: string
}

interface BenchVoicePickerProps {
  /** The optional voices on offer. Empty hides the picker. */
  voices: readonly BenchVoiceOption[]
  /** The chosen voice id, or null for the standard voice. */
  value: string | null
  onChange: (voiceId: string | null) => void
}

const STANDARD = {
  name: 'Standard voice',
  description: "The Bench's built-in voice.",
}

/**
 * Which voice the bench speaks in. Standard unless the student opts in to one
 * of the others, which a separate company reads aloud. The picker says so,
 * because choosing one sends the bench's words somewhere the standard voice
 * does not.
 */
export function BenchVoicePicker({ voices, value, onChange }: BenchVoicePickerProps) {
  const name = useId()
  const legendId = useId()
  if (voices.length === 0) return null

  // A hearing can name a voice the server has since stopped offering. It will
  // be heard in the standard voice, so that is what the form shows.
  const selected = voices.find((voice) => voice.id === value) ?? null
  const options = [
    { id: null, ...STANDARD },
    ...voices.map((voice) => ({ ...voice, id: voice.id as string | null })),
  ]

  return (
    // Named by id: a legend only names its fieldset as a direct child, and
    // this one sits in a row with the current choice.
    <fieldset
      aria-labelledby={legendId}
      className="rounded-lg border border-ink/20 bg-bg px-4 py-3 shadow-sm"
    >
      <div className="flex items-baseline justify-between gap-3">
        <legend id={legendId} className="hearing-eyebrow">
          The bench&rsquo;s voice
        </legend>
        <span className="hearing-caption">{selected?.name ?? STANDARD.name}</span>
      </div>
      <p className="hearing-body-secondary mt-1">
        Every judge on the panel speaks in it. The standard voice is used unless you choose another.
      </p>

      <div className="mt-3 flex flex-col gap-2">
        {options.map((option) => {
          const checked = option.id === (selected?.id ?? null)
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
        The voices other than the standard one are read aloud by ElevenLabs, a separate company. If
        you choose one, the words the bench speaks are sent to ElevenLabs. If it is unavailable
        during your hearing, the bench carries on in the standard voice.
      </p>
    </fieldset>
  )
}
