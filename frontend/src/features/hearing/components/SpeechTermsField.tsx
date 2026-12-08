import { useId } from 'react'
import { MAX_MANUAL_SPEECH_TERMS, parseManualSpeechTerms } from '../speechPhrases'

interface SpeechTermsFieldProps {
  value: string
  onChange: (value: string) => void
}

/**
 * Words the transcriber should expect. Party names and cited cases are pulled
 * from the briefs automatically; this is for what the briefs do not spell out.
 */
export function SpeechTermsField({ value, onChange }: SpeechTermsFieldProps) {
  const id = useId()
  const count = parseManualSpeechTerms(value).length

  return (
    <div className="rounded-lg border border-ink/20 bg-bg px-4 py-3 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="hearing-eyebrow">
          Words to listen for
        </label>
        <span className="hearing-caption">
          {count > 0 ? `${count} / ${MAX_MANUAL_SPEECH_TERMS}` : 'Optional'}
        </span>
      </div>
      <p className="hearing-body-secondary mt-1">
        Party names and cited cases from the briefs are added automatically. Add names, terms of
        art, or Latin the transcriber might mishear, one per line or separated by commas.
      </p>
      <textarea
        id={id}
        value={value}
        rows={2}
        placeholder="Okonkwo, res judicata, Daubert"
        onChange={(event) => onChange(event.target.value)}
        className="
          hearing-input mt-2 w-full resize-y rounded-md border-2 border-field-border bg-bg px-3 py-2.5
          focus:border-purple-700 focus-visible:border-purple-700
        "
      />
    </div>
  )
}
