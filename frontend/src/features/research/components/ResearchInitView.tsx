import { useEffect, useRef, useState } from 'react'
import { PinButton } from '../../../components/shared/PinButton'
import { RowMenu, type RowMenuItem } from '../../../components/shared/RowMenu'
import { useHistoryStore } from '../../../stores/historyStore'

type Scope = 'all' | 'federal' | 'state' | 'appellate'

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'federal', label: 'Federal' },
  { value: 'state', label: 'State' },
  { value: 'appellate', label: 'Appellate' },
]

interface RecentSearch {
  id: string
  query: string
  count: number
  ago: string
  pinned: boolean
}

const INITIAL_RECENTS: RecentSearch[] = [
  {
    id: 'rs1',
    query: 'Spoliation sanctions when ESI is overwritten',
    count: 24,
    ago: '2h',
    pinned: false,
  },
  {
    id: 'rs2',
    query: 'Apex deposition doctrine in 2nd Circuit',
    count: 12,
    ago: 'Yesterday',
    pinned: false,
  },
  {
    id: 'rs3',
    query: 'Implied warranty after a partial assignment',
    count: 9,
    ago: '3d',
    pinned: false,
  },
  {
    id: 'rs4',
    query: 'Recent rulings on AI-generated evidence',
    count: 31,
    ago: '1w',
    pinned: false,
  },
]

interface ResearchInitViewProps {
  id: string
}

export function ResearchInitView({ id }: ResearchInitViewProps) {
  const markStarted = useHistoryStore((s) => s.markStarted)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [recents, setRecents] = useState<RecentSearch[]>(INITIAL_RECENTS)

  const dirtyRef = useRef(false)
  function handleQueryChange(v: string) {
    setQuery(v)
    if (v.length > 0) dirtyRef.current = true
  }

  function handleSubmit() {
    const trimmed = query.trim()
    if (trimmed.length === 0) return
    markStarted('research', id, trimmed)
  }

  // Drop the placeholder entry on unmount if the user never typed a query.
  // The settled timer skips StrictMode's dev-time double mount/unmount.
  useEffect(() => {
    let settled = false
    const timer = setTimeout(() => {
      settled = true
    }, 60)
    return () => {
      clearTimeout(timer)
      if (!settled) return
      if (dirtyRef.current) return
      const entry = useHistoryStore.getState().byMode.research.find((e) => e.id === id)
      if (entry && entry.started === false) {
        useHistoryStore.getState().remove('research', id)
      }
    }
  }, [id])

  function togglePin(rid: string) {
    setRecents((rs) => rs.map((r) => (r.id === rid ? { ...r, pinned: !r.pinned } : r)))
  }
  function remove(rid: string) {
    setRecents((rs) => rs.filter((r) => r.id !== rid))
  }
  function clearAll() {
    setRecents((rs) => rs.filter((r) => r.pinned))
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-12">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          The Bench Library · Case Research
        </span>
        <h1 className="font-display text-4xl leading-tight text-ink">
          What are we looking for today?
        </h1>
        <DingbatRule />
        <p className="max-w-xl text-[15px] leading-relaxed text-text">
          Cite a doctrine, paraphrase a fact pattern, or paste a passage. The Bench surfaces
          precedent, hostile authority, and the angles you might be missing.
        </p>
      </header>

      <SearchPrompt value={query} onChange={handleQueryChange} onSubmit={handleSubmit} />

      <ScopeChips scope={scope} onChange={setScope} />

      <Recents recents={recents} onTogglePin={togglePin} onDelete={remove} onClearAll={clearAll} />
    </div>
  )
}

function DingbatRule() {
  return (
    <span
      aria-hidden="true"
      className="my-1 inline-flex items-center gap-3 font-display text-[12px] tracking-[0.4em] text-ink/40"
    >
      <span className="h-px flex-1 bg-ink/15" />
      <span className="flex items-center gap-1.5">
        <span className="h-1 w-1 rounded-full bg-ink/30" />
        <span className="h-1 w-1 rounded-full bg-ink/30" />
        <span className="h-1 w-1 rounded-full bg-ink/30" />
      </span>
      <span className="h-px flex-1 bg-ink/15" />
    </span>
  )
}

function SearchPrompt({
  value,
  onChange,
  onSubmit,
}: {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="
        group/prompt relative flex flex-col gap-3
        rounded-lg border border-ink/20 bg-bg p-4
      "
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            onSubmit()
          }
        }}
        rows={3}
        placeholder="e.g. Successor liability when assets are transferred mid-litigation in California…"
        className="
          w-full resize-none bg-transparent text-[15px] leading-relaxed text-ink
          placeholder:text-muted focus:outline-none focus-visible:outline-none
        "
      />
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-[12px] text-muted">
          <span className="flex items-center gap-1.5">
            <kbd
              className="
                inline-flex h-5 items-center rounded border border-border bg-bg
                px-1.5 font-mono text-[10.5px] tracking-[0.04em] text-muted
              "
            >
              Cmd + Enter
            </kbd>
            <span>to search</span>
          </span>
          {value.trim().length > 0 && (
            <span className="font-mono text-[10.5px] text-muted">
              {value.trim().split(/\s+/).length} words
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={value.trim().length === 0}
          className="
            inline-flex items-center gap-1.5 rounded-[6px]
            bg-ink px-3.5 py-1.5 text-[13px] tracking-[0.005em] text-bg
            transition-colors hover:bg-purple-700
            disabled:cursor-not-allowed disabled:bg-muted disabled:hover:bg-muted
          "
        >
          Search
        </button>
      </div>
    </form>
  )
}

function ScopeChips({ scope, onChange }: { scope: Scope; onChange: (s: Scope) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
        Scope
      </span>
      <div className="flex flex-wrap gap-1.5">
        {SCOPES.map((s) => {
          const active = s.value === scope
          return (
            <button
              key={s.value}
              type="button"
              onClick={() => onChange(s.value)}
              data-active={active ? 'true' : 'false'}
              className="
                rounded-full border border-ink/15 bg-bg px-3 py-1
                text-[12px] tracking-[0.01em] text-text transition-colors
                hover:border-purple-200 hover:bg-purple-50 hover:text-ink
                data-[active=true]:border-purple-300
                data-[active=true]:bg-purple-50
                data-[active=true]:text-ink
              "
            >
              {s.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Recents({
  recents,
  onTogglePin,
  onDelete,
  onClearAll,
}: {
  recents: RecentSearch[]
  onTogglePin: (id: string) => void
  onDelete: (id: string) => void
  onClearAll: () => void
}) {
  if (recents.length === 0) {
    return (
      <section className="flex flex-col gap-3">
        <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          Recent searches
        </span>
        <p className="text-[13.5px] text-muted">No recent searches.</p>
      </section>
    )
  }

  const unpinnedCount = recents.filter((r) => !r.pinned).length

  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-baseline justify-between">
        <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          Recent searches
        </span>
        {unpinnedCount > 0 && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Clear all unpinned recent searches?')) onClearAll()
            }}
            className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-ink"
          >
            Clear unpinned
          </button>
        )}
      </header>
      <ul className="flex flex-col">
        {recents.map((item, i) => (
          <li key={item.id}>
            <RecentRow
              item={item}
              index={i}
              firstInGroup={i === 0}
              onTogglePin={() => onTogglePin(item.id)}
              onDelete={() => onDelete(item.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function RecentRow({
  item,
  index,
  firstInGroup,
  onTogglePin,
  onDelete,
}: {
  item: RecentSearch
  index: number
  firstInGroup: boolean
  onTogglePin: () => void
  onDelete: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  const menuItems: RowMenuItem[] = [
    { label: item.pinned ? 'Unpin' : 'Pin to top', onClick: onTogglePin },
    {
      label: 'Copy query',
      onClick: () => {
        void navigator.clipboard?.writeText(item.query).catch(() => {})
      },
    },
    {
      label: 'Delete',
      separator: true,
      destructive: true,
      onClick: onDelete,
    },
  ]

  return (
    <div
      className="group/recent flex items-center gap-4 border-t border-border py-3"
      style={{ borderTopWidth: firstInGroup ? '0' : undefined }}
      data-actions-visible={menuOpen || item.pinned ? 'true' : 'false'}
    >
      <button
        type="button"
        className="
          flex min-w-0 flex-1 items-center gap-4 text-left transition-colors
          hover:text-ink
        "
      >
        <span className="font-display text-[11px] tracking-[0.08em] text-muted transition-colors group-hover/recent:text-purple-600">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14.5px] text-text transition-colors group-hover/recent:text-ink">
            {item.query}
          </span>
          <span className="mt-0.5 flex items-center gap-2 font-display text-[10.5px] uppercase tracking-[0.1em] text-muted">
            <span>{item.count} results</span>
            <span aria-hidden="true">·</span>
            <span>{item.ago}</span>
          </span>
        </span>
      </button>
      <div
        className="
          flex shrink-0 items-center gap-0.5
          opacity-0 transition-opacity duration-150
          group-hover/recent:opacity-100
          group-data-[actions-visible=true]/recent:opacity-100
        "
      >
        <PinButton pinned={item.pinned} onToggle={onTogglePin} />
        <RowMenu items={menuItems} onOpenChange={setMenuOpen} />
      </div>
    </div>
  )
}
