import { StartHearingLink } from './StartHearingLink'

const rotatingWords = ['Practice', 'Research', 'Learn'] as const

export function Hero() {
  return (
    <section className="px-6 pt-24 pb-32 md:pt-36 md:pb-40">
      <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
        <h1
          aria-label={`${rotatingWords.join(', ')} with the bench`}
          className="rise tracking-[-0.02em] text-ink"
          style={{
            animationDelay: '200ms',
            fontSize: 'clamp(2.75rem, 6vw, 5.5rem)',
            lineHeight: 1.05,
          }}
        >
          <span
            aria-hidden
            className="word-rotator pb-2 font-display font-semibold text-ink md:pb-3 lg:pb-4"
          >
            {rotatingWords.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </span>
          <br aria-hidden />
          <span className="font-light text-purple-700">with the bench</span>
        </h1>

        <p
          className="rise mt-8 max-w-2xl font-light text-text"
          style={{
            animationDelay: '450ms',
            fontSize: 'clamp(1.125rem, 1.5vw, 1.375rem)',
            lineHeight: 1.55,
          }}
        >
          An AI-driven legal simulation. Argue your case, receive line-by-line analysis, and refine
          until reflex.
        </p>

        <div
          className="rise mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-4"
          style={{ animationDelay: '650ms' }}
        >
          <StartHearingLink
            className="
              relative text-sm font-medium text-ink
              after:absolute after:left-0 after:-bottom-1 after:h-px after:w-full
              after:bg-ink after:transition-colors
              hover:after:bg-purple-600
            "
          >
            Begin a hearing
          </StartHearingLink>
          <a
            href="#methodology"
            className="
              relative text-sm font-medium text-ink
              after:absolute after:left-0 after:-bottom-1 after:h-px after:w-full
              after:bg-ink after:transition-colors
              hover:after:bg-purple-600
            "
          >
            See methodology
          </a>
        </div>
      </div>
    </section>
  )
}
