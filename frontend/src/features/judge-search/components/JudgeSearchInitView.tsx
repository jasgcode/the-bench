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

interface JudgeRow {
  id: string
  name: string
  court: string
  initials: string
  appointed: string
  caseload: number
  pinned: boolean
}

const INITIAL_JUDGES: JudgeRow[] = [
  {
    id: 'j1',
    name: 'Hon. Maria Velasquez',
    court: 'S.D.N.Y., Civil',
    initials: 'MV',
    appointed: '2014',
    caseload: 312,
    pinned: true,
  },
  {
    id: 'j2',
    name: 'Hon. Daniel Okonkwo',
    court: '9th Cir., Appellate',
    initials: 'DO',
    appointed: '2009',
    caseload: 184,
    pinned: true,
  },
  {
    id: 'j3',
    name: 'Hon. Priya Raman',
    court: 'Cal. Sup. Ct., Los Angeles',
    initials: 'PR',
    appointed: '2018',
    caseload: 247,
    pinned: false,
  },
  {
    id: 'j4',
    name: 'Hon. Theodore Marsh',
    court: 'D. Mass., Patent',
    initials: 'TM',
    appointed: '2003',
    caseload: 98,
    pinned: false,
  },
]

interface JudgeSearchInitViewProps {
  id: string
}

export function JudgeSearchInitView({ id }: JudgeSearchInitViewProps) {
  const markStarted = useHistoryStore((s) => s.markStarted)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [judges, setJudges] = useState<JudgeRow[]>(INITIAL_JUDGES)

  const dirtyRef = useRef(false)
  function handleQueryChange(v: string) {
    setQuery(v)
    if (v.length > 0) dirtyRef.current = true
  }

  function handleSubmit() {
    const trimmed = query.trim()
    if (trimmed.length === 0) return
    markStarted('judge-search', id, trimmed)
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
      const entry = useHistoryStore.getState().byMode['judge-search'].find((e) => e.id === id)
      if (entry && entry.started === false) {
        useHistoryStore.getState().remove('judge-search', id)
      }
    }
  }, [id])

  function togglePin(rid: string) {
    setJudges((js) => js.map((j) => (j.id === rid ? { ...j, pinned: !j.pinned } : j)))
  }
  function remove(rid: string) {
    setJudges((js) => js.filter((j) => j.id !== rid))
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-12">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          The Bench Directory · Judge Search
        </span>
        <h1 className="font-display text-4xl leading-tight text-ink">Who's hearing your matter?</h1>
        <DottedRule />
        <p className="max-w-xl text-[15px] leading-relaxed text-text">
          Look up a judge by name, jurisdiction, or court. The Bench compiles their opinions,
          signature rulings, and patterns that shape strategy.
        </p>
      </header>

      <SearchPrompt value={query} onChange={handleQueryChange} onSubmit={handleSubmit} />

      <ScopeChips scope={scope} onChange={setScope} />

      <JudgesList judges={judges} onTogglePin={togglePin} onRemove={remove} />
    </div>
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
        relative flex items-center gap-3
        rounded-lg border border-ink/20 bg-bg px-4 py-3
      "
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="shrink-0 text-muted"
      >
        <circle cx="7" cy="7" r="4.25" stroke="currentColor" strokeWidth="1.4" fill="none" />
        <path
          d="M10.5 10.5L13.5 13.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Judge name, court, or jurisdiction…"
        className="
          flex-1 bg-transparent text-[15px] leading-relaxed text-ink
          placeholder:text-muted focus:outline-none focus-visible:outline-none
        "
      />
      {value.length > 0 && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="
            inline-flex h-6 w-6 items-center justify-center rounded-full
            text-muted transition-colors hover:bg-purple-50 hover:text-ink
          "
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M2.5 2.5l5 5M7.5 2.5l-5 5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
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

function JudgesList({
  judges,
  onTogglePin,
  onRemove,
}: {
  judges: JudgeRow[]
  onTogglePin: (id: string) => void
  onRemove: (id: string) => void
}) {
  const pinned = judges.filter((j) => j.pinned)
  const recent = judges.filter((j) => !j.pinned)

  if (judges.length === 0) {
    return <p className="text-[13.5px] text-muted">No judges in your list yet.</p>
  }

  return (
    <div className="flex flex-col gap-8">
      {pinned.length > 0 && (
        <JudgesGroup label="Pinned" judges={pinned} onTogglePin={onTogglePin} onRemove={onRemove} />
      )}
      {recent.length > 0 && (
        <JudgesGroup
          label="Recently viewed"
          judges={recent}
          onTogglePin={onTogglePin}
          onRemove={onRemove}
        />
      )}
    </div>
  )
}

function JudgesGroup({
  label,
  judges,
  onTogglePin,
  onRemove,
}: {
  label: string
  judges: JudgeRow[]
  onTogglePin: (id: string) => void
  onRemove: (id: string) => void
}) {
  return (
    <section className="flex flex-col gap-3">
      <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
        {label}
      </span>
      <ul className="flex flex-col">
        {judges.map((judge, i) => (
          <li key={judge.id}>
            <JudgeRowItem
              judge={judge}
              firstInGroup={i === 0}
              onTogglePin={() => onTogglePin(judge.id)}
              onRemove={() => onRemove(judge.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function JudgeRowItem({
  judge,
  firstInGroup,
  onTogglePin,
  onRemove,
}: {
  judge: JudgeRow
  firstInGroup: boolean
  onTogglePin: () => void
  onRemove: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  const menuItems: RowMenuItem[] = [
    { label: judge.pinned ? 'Unpin' : 'Pin to top', onClick: onTogglePin },
    {
      label: 'Copy citation',
      onClick: () => {
        void navigator.clipboard
          ?.writeText(`${judge.name}, ${judge.court} (appointed ${judge.appointed}).`)
          .catch(() => {})
      },
    },
    {
      label: 'Remove from list',
      separator: true,
      destructive: true,
      confirmLabel: 'Confirm remove',
      onClick: onRemove,
    },
  ]

  return (
    <div
      className="group/judge flex items-center gap-4 border-t border-border py-3.5"
      style={{ borderTopWidth: firstInGroup ? '0' : undefined }}
      data-actions-visible={menuOpen || judge.pinned ? 'true' : 'false'}
    >
      <button
        type="button"
        className="
          flex min-w-0 flex-1 items-center gap-4 text-left transition-colors
          hover:text-ink
        "
      >
        <span
          aria-hidden="true"
          className="
            inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full
            border border-ink/15 bg-bg text-[12px] font-medium tracking-[0.04em]
            text-ink transition-colors
            group-hover/judge:border-purple-300 group-hover/judge:bg-purple-50
          "
        >
          {judge.initials}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14.5px] text-text transition-colors group-hover/judge:text-ink">
            {judge.name}
          </span>
          <span className="mt-0.5 flex items-center gap-2 font-display text-[10.5px] uppercase tracking-[0.1em] text-muted">
            <span className="truncate">{judge.court}</span>
            <span aria-hidden="true">·</span>
            <span>Apptd {judge.appointed}</span>
            <span aria-hidden="true">·</span>
            <span>{judge.caseload} cases</span>
          </span>
        </span>
      </button>
      <div
        className="
          flex shrink-0 items-center gap-0.5
          opacity-0 transition-opacity duration-150
          group-hover/judge:opacity-100
          group-data-[actions-visible=true]/judge:opacity-100
        "
      >
        <PinButton pinned={judge.pinned} onToggle={onTogglePin} />
        <RowMenu items={menuItems} onOpenChange={setMenuOpen} />
      </div>
    </div>
  )
}

function DottedRule() {
  return (
    <span
      aria-hidden="true"
      className="my-1 block h-[5px] w-full max-w-[26rem]"
      style={{
        backgroundImage: 'radial-gradient(circle, currentColor 0.7px, transparent 0.9px)',
        backgroundSize: '6px 5px',
        backgroundRepeat: 'repeat-x',
        color: 'rgb(26 22 37 / 0.45)',
      }}
    />
  )
}
