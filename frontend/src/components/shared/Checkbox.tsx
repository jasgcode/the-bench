import type { ChangeEvent } from 'react'

import { CheckIcon } from './icons'

/**
 * A checkbox whose box we draw ourselves.
 *
 * The input stays a real `<input type="checkbox">`, only visually hidden, so
 * labels, `role="checkbox"`, keyboard focus, and form semantics are untouched. `accent-color` was the previous approach; it hands the box to the
 * platform, which paints a heavy filled square with its own tick and ignores
 * our stroke weights entirely.
 */
export function Checkbox({
  id,
  checked,
  onChange,
  className,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
}: {
  id?: string
  checked: boolean
  onChange: (checked: boolean) => void
  className?: string
  'aria-label'?: string
  'aria-describedby'?: string
}) {
  return (
    <span className={`relative inline-flex shrink-0 ${className ?? ''}`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.checked)}
        className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
      <span
        aria-hidden="true"
        data-checked={checked ? 'true' : 'false'}
        className="
          pointer-events-none flex h-[18px] w-[18px] items-center justify-center rounded-[5px]
          border border-field-border bg-bg text-bg transition-colors
          data-[checked=true]:border-purple-700 data-[checked=true]:bg-purple-700
          peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2
          peer-focus-visible:outline-purple-700
        "
      >
        {checked ? <CheckIcon size={12} /> : null}
      </span>
    </span>
  )
}
