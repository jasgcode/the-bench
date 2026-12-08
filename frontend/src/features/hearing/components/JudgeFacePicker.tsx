import { useId } from 'react'
import { JUDGE_FACES } from '../../courtroom-3d/avatar/judgeFaces'

interface JudgeFacePickerProps {
  value: string
  onChange: (faceId: string) => void
}

/**
 * The face the bench wears during the hearing. One face per session: every
 * judge on the panel speaks through it.
 */
export function JudgeFacePicker({ value, onChange }: JudgeFacePickerProps) {
  const name = useId()
  const selected = JUDGE_FACES.find((face) => face.id === value)

  return (
    <fieldset className="rounded-lg border border-ink/20 bg-bg px-4 py-3 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <legend className="hearing-eyebrow">The bench&rsquo;s face</legend>
        {selected ? <span className="hearing-caption">{selected.label}</span> : null}
      </div>
      <p className="hearing-body-secondary mt-1">
        Shown during the hearing. Every judge on the panel speaks through it.
      </p>

      <div className="mt-3 flex flex-wrap gap-3">
        {JUDGE_FACES.map((face) => {
          const checked = face.id === value
          return (
            <label key={face.id} className="group cursor-pointer" title={face.description}>
              <input
                type="radio"
                name={name}
                value={face.id}
                checked={checked}
                onChange={() => onChange(face.id)}
                className="peer sr-only"
                aria-label={`${face.label}: ${face.description}`}
              />
              <img
                src={face.thumbnailUrl}
                alt=""
                width={64}
                height={64}
                loading="lazy"
                className="
                  h-16 w-16 rounded-full border-2 border-transparent object-cover
                  opacity-80 transition
                  group-hover:opacity-100
                  peer-checked:border-purple-600 peer-checked:opacity-100
                  peer-focus-visible:ring-2 peer-focus-visible:ring-purple-600
                  peer-focus-visible:ring-offset-2
                "
              />
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
