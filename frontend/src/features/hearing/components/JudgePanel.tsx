import type { ReactNode } from 'react'

interface JudgePanelProps {
  judgeNote: string
  /** The bench's face. Replaces the monogram when present. */
  avatar?: ReactNode
}

export function JudgePanel({ judgeNote, avatar }: JudgePanelProps) {
  return (
    <section aria-label="Judge" className="rounded-lg border border-border bg-bg">
      <header className="flex items-baseline justify-between border-b border-border px-5 py-3">
        <span className="hearing-eyebrow">On the bench</span>
      </header>

      {avatar ? <div className="h-64 border-b border-border p-3">{avatar}</div> : null}

      <div className="flex items-center gap-4 px-5 py-5">
        {avatar ? null : (
          <span
            aria-hidden="true"
            className="
            inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full
            bg-ink text-[15px] font-medium tracking-[0.04em] text-bg
          "
          >
            J
          </span>
        )}
        <div className="min-w-0">
          <div className="font-display text-lg leading-snug text-ink">The panel</div>
          <div className="hearing-eyebrow mt-1">One voice for the whole panel</div>
        </div>
      </div>

      <div className="border-t border-border px-5 py-4">
        <div className="hearing-eyebrow">Panel instructions</div>
        <p className="hearing-body-secondary mt-2">
          {judgeNote || 'None. Each judge asks from its own prompt.'}
        </p>
      </div>
    </section>
  )
}
