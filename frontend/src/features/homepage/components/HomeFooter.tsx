const columns = [
  {
    title: 'Platform',
    links: ['Hearings', 'Methodology', 'Pricing', 'Changelog'],
  },
  {
    title: 'Cases',
    links: ['Library', 'Federal', 'State', 'Moot'],
  },
]

const LEGAL_HREFS: Record<string, string> = {
  Hearings: '/',
  Methodology: '/#methodology',
}

export function HomeFooter() {
  return (
    <footer className="border-t border-border px-6 py-20">
      <div className="mx-auto max-w-7xl">
        <div className="grid grid-cols-1 gap-y-10 sm:grid-cols-3 sm:gap-y-12 sm:gap-x-8">
          {columns.map((col) => (
            <div key={col.title}>
              <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-muted">
                {col.title}
              </div>
              <ul className="mt-6 space-y-3">
                {col.links.map((link) => (
                  <li key={link}>
                    {LEGAL_HREFS[link] ? (
                      <a
                        href={LEGAL_HREFS[link]}
                        className="text-sm text-text transition-colors hover:text-purple-700"
                      >
                        {link}
                      </a>
                    ) : (
                      <span className="text-sm text-muted" title="Not included in the alpha">
                        {link} · later
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-20 flex flex-col gap-4 border-t border-border pt-8 md:flex-row md:items-center md:justify-between">
          <span className="text-ink uppercase font-extrabold text-[13px] tracking-[0.18em]">
            THE BENCH
          </span>
          <span className="text-[12px] text-muted">
            &copy; 2026 The Bench. All rights reserved.
          </span>
        </div>
      </div>
    </footer>
  )
}
