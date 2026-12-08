interface UnderConstructionProps {
  title: string
  label: string
}

export function UnderConstruction({ title, label }: UnderConstructionProps) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-12">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          {label}
        </span>
        <h1 className="font-display text-4xl leading-tight text-ink">{title}</h1>
        <span aria-hidden="true" className="my-1 flex flex-col gap-[3px]">
          <span className="block h-px bg-ink/35" />
          <span className="block h-px bg-ink/35" />
        </span>
        <p className="max-w-xl text-[15px] leading-relaxed text-text">
          This workspace is connected to the backend and will open when the server marks the feature
          available.
        </p>
      </header>

      <section className="rounded-lg border border-border bg-bg px-6 py-5">
        <div className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          Server state
        </div>
        <div className="mt-2 inline-flex items-center rounded-full bg-purple-50 px-2.5 py-1 font-display text-[10.5px] uppercase tracking-[0.14em] text-purple-700">
          Under construction
        </div>
      </section>
    </div>
  )
}
