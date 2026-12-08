import { StartHearingLink } from './StartHearingLink'

/* The page's bottom call to action, the only CTA below the hero, so the two
 * don't stack and compete. */

export function ClosingCta() {
  return (
    <section className="border-t border-border px-6 py-24 text-center md:py-32">
      <h2
        className="mx-auto max-w-2xl font-semibold tracking-[-0.02em] text-ink"
        style={{ fontSize: 'clamp(1.875rem, 4vw, 3rem)', lineHeight: 1.08 }}
      >
        Take a reading on your next argument.
      </h2>
      <StartHearingLink className="mt-9 inline-flex items-center gap-2 rounded-md bg-ink px-7 py-3.5 text-sm font-medium text-bg transition-colors hover:bg-purple-700">
        Begin a hearing
      </StartHearingLink>
    </section>
  )
}
