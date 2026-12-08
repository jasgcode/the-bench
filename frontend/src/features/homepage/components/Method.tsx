/* The loop, as a genuine sequence, so the numbering carries real order rather
 * than decorating the layout. Anchored to #methodology for the hero's link. */

const steps = [
  { n: '01', label: 'Brief', body: 'Pick a case and a posture. Read the record cold.' },
  { n: '02', label: 'Argue', body: 'Take the floor. The bench presses where it counts.' },
  {
    n: '03',
    label: 'Read',
    body: 'Get the evaluation back: every rubric row, quoting what you said.',
  },
  { n: '04', label: 'Refine', body: 'Re-argue with the weak hinge rebuilt.' },
]

export function Method() {
  return (
    <section id="methodology" className="border-t border-border px-6 py-20 md:py-28">
      <div className="mx-auto max-w-7xl">
        <h2
          className="max-w-2xl font-semibold tracking-[-0.02em] text-ink"
          style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.75rem)', lineHeight: 1.08 }}
        >
          One loop, run until reflex.
        </h2>
        <ol className="mt-14 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <li key={s.n}>
              <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums text-purple-700">
                {s.n}
                <span aria-hidden className="h-px flex-1 bg-border" />
              </div>
              <h3 className="mt-5 text-xl font-semibold tracking-[-0.01em] text-ink">{s.label}</h3>
              <p className="mt-2 font-light text-text" style={{ lineHeight: 1.55 }}>
                {s.body}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
