/**
 * Shared line icons.
 *
 * These replace the literal glyphs (`>`, `✓`) and the browser's own
 * `accent-color` checkbox that used to stand in for icons. Text glyphs pick up
 * the surrounding font, so they shifted weight and baseline between the display
 * and body faces; these do not. Everything is stroked in `currentColor` at a
 * 16-unit viewBox so an icon inherits the colour and sizing of its label.
 */

type IconProps = {
  /** Rendered size in px. Defaults to the cap height of body copy. */
  size?: number
  className?: string
}

/**
 * The disclosure indicator. Points down when the section is closed and is
 * rotated 180 degrees by the caller when it opens. See the disclosure
 * convention in FRONTEND.md. It points down, never sideways: a sideways
 * chevron is the file-tree affordance, and it reads as a stray `>`.
 */
export function DisclosureIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3.5 6 8 10.5 12.5 6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CheckIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3.5 8.5 6.5 11.5 12.5 4.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
