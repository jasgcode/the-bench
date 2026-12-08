import { useState } from 'react'
import { useHistoryStore } from '../../../stores/historyStore'

interface ResearchActiveSearchBarProps {
  id: string
  currentQuery: string
}

// Re-mounted by the dispatcher's `key={id}` whenever the user navigates
// between research entries, so initializing state once from `currentQuery`
// is sufficient, no sync effect needed.
export function ResearchActiveSearchBar({ id, currentQuery }: ResearchActiveSearchBarProps) {
  const markStarted = useHistoryStore((s) => s.markStarted)
  const [value, setValue] = useState(currentQuery)

  function handleSubmit() {
    const trimmed = value.trim()
    if (trimmed.length === 0 || trimmed === currentQuery.trim()) return
    markStarted('research', id, trimmed)
  }

  const dirty = value.trim() !== currentQuery.trim() && value.trim().length > 0

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        handleSubmit()
      }}
      className="
        sticky top-0 z-20 -mx-2 flex items-center gap-3 border-b border-border
        bg-bg/95 px-2 py-3 backdrop-blur
      "
    >
      <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
        Refine
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Refine the search…"
        className="
          flex-1 rounded-md border border-ink/15 bg-bg px-3 py-1.5 text-[13.5px] text-ink
          placeholder:text-muted focus:border-purple-300 focus:outline-none focus-visible:outline-none
        "
      />
      <button
        type="submit"
        disabled={!dirty}
        className="
          inline-flex items-center gap-1.5 rounded-[6px]
          bg-ink px-3 py-1.5 text-[12.5px] tracking-[0.005em] text-bg
          transition-colors hover:bg-purple-700
          disabled:cursor-not-allowed disabled:bg-muted disabled:hover:bg-muted
        "
      >
        Re-search
      </button>
    </form>
  )
}
