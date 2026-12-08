import { useState } from 'react'
import { PinButton } from '../../components/shared/PinButton'
import { RowMenu, type RowMenuItem } from '../../components/shared/RowMenu'

type Kind = 'brief' | 'transcript' | 'memo' | 'citation' | 'opinion'
type Filter = 'all' | Kind

interface Artifact {
  id: string
  name: string
  kind: Kind
  source: string
  updatedAt: string
  pinned: boolean
}

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'brief', label: 'Briefs' },
  { value: 'transcript', label: 'Transcripts' },
  { value: 'memo', label: 'Memos' },
  { value: 'citation', label: 'Citations' },
  { value: 'opinion', label: 'Opinions' },
]

const KIND_LABELS: Record<Kind, string> = {
  brief: 'Brief',
  transcript: 'Transcript',
  memo: 'Memo',
  citation: 'Citation',
  opinion: 'Opinion',
}

// Empty for a real account, artifacts accrue as the user generates them.
// (Swap to a per-user fetch when an artifacts endpoint lands.)
const INITIAL_ARTIFACTS: Artifact[] = []

export function ArtifactsView() {
  const [filter, setFilter] = useState<Filter>('all')
  const [artifacts, setArtifacts] = useState<Artifact[]>(INITIAL_ARTIFACTS)

  function togglePin(id: string) {
    setArtifacts((xs) => xs.map((a) => (a.id === id ? { ...a, pinned: !a.pinned } : a)))
  }
  function remove(id: string) {
    setArtifacts((xs) => xs.filter((a) => a.id !== id))
  }

  const filtered = artifacts.filter((a) => filter === 'all' || a.kind === filter)
  const pinned = filtered.filter((a) => a.pinned)
  const recent = filtered.filter((a) => !a.pinned)

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-12">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[14px] uppercase tracking-[0.14em] text-muted">
          The Bench Library · Artifacts
        </span>
        <h1 className="font-display text-4xl leading-tight text-ink">
          Everything you've drawn from the record
        </h1>
        <DingbatRule />
        <p className="max-w-xl text-[15px] leading-relaxed text-text">
          Briefs you've uploaded, transcripts the bench has produced, memos and citations you've
          kept. Pin the ones you want to find again without scrolling.
        </p>
      </header>

      <FilterChips filter={filter} onChange={setFilter} />

      {filtered.length === 0 ? (
        <p className="text-[13.5px] text-muted">No artifacts in this view.</p>
      ) : (
        <div className="flex flex-col gap-8">
          {pinned.length > 0 && (
            <ArtifactsGroup
              label="Pinned"
              artifacts={pinned}
              onTogglePin={togglePin}
              onRemove={remove}
            />
          )}
          {recent.length > 0 && (
            <ArtifactsGroup
              label="Recent"
              artifacts={recent}
              onTogglePin={togglePin}
              onRemove={remove}
            />
          )}
        </div>
      )}
    </div>
  )
}

function FilterChips({ filter, onChange }: { filter: Filter; onChange: (f: Filter) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
        Filter
      </span>
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const active = f.value === filter
          return (
            <button
              key={f.value}
              type="button"
              onClick={() => onChange(f.value)}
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
              {f.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ArtifactsGroup({
  label,
  artifacts,
  onTogglePin,
  onRemove,
}: {
  label: string
  artifacts: Artifact[]
  onTogglePin: (id: string) => void
  onRemove: (id: string) => void
}) {
  return (
    <section className="flex flex-col gap-3">
      <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
        {label}
      </span>
      <ul className="flex flex-col">
        {artifacts.map((a, i) => (
          <li key={a.id}>
            <ArtifactRow
              artifact={a}
              firstInGroup={i === 0}
              onTogglePin={() => onTogglePin(a.id)}
              onRemove={() => onRemove(a.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ArtifactRow({
  artifact,
  firstInGroup,
  onTogglePin,
  onRemove,
}: {
  artifact: Artifact
  firstInGroup: boolean
  onTogglePin: () => void
  onRemove: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  const menuItems: RowMenuItem[] = [
    { label: artifact.pinned ? 'Unpin' : 'Pin to top', onClick: onTogglePin },
    {
      label: 'Copy reference',
      onClick: () => {
        void navigator.clipboard
          ?.writeText(`${artifact.name} (${KIND_LABELS[artifact.kind]}, ${artifact.source})`)
          .catch(() => {})
      },
    },
    {
      label: 'Delete',
      separator: true,
      destructive: true,
      onClick: onRemove,
    },
  ]

  return (
    <div
      className="group/artifact flex items-center gap-4 border-t border-border py-3.5"
      style={{ borderTopWidth: firstInGroup ? '0' : undefined }}
      data-actions-visible={menuOpen || artifact.pinned ? 'true' : 'false'}
    >
      <button
        type="button"
        className="
          flex min-w-0 flex-1 items-center gap-4 text-left transition-colors
          hover:text-ink
        "
      >
        <KindIcon kind={artifact.kind} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14.5px] text-text transition-colors group-hover/artifact:text-ink">
            {artifact.name}
          </span>
          <span className="mt-0.5 flex items-center gap-2 font-display text-[10.5px] uppercase tracking-[0.1em] text-muted">
            <span>{KIND_LABELS[artifact.kind]}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{artifact.source}</span>
            <span aria-hidden="true">·</span>
            <span>{artifact.updatedAt}</span>
          </span>
        </span>
      </button>
      <div
        className="
          flex shrink-0 items-center gap-0.5
          opacity-0 transition-opacity duration-150
          group-hover/artifact:opacity-100
          group-data-[actions-visible=true]/artifact:opacity-100
        "
      >
        <PinButton pinned={artifact.pinned} onToggle={onTogglePin} />
        <RowMenu items={menuItems} onOpenChange={setMenuOpen} />
      </div>
    </div>
  )
}

function KindIcon({ kind }: { kind: Kind }) {
  return (
    <span
      aria-hidden="true"
      data-kind={kind}
      className="
        inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md
        border border-ink/15 bg-bg font-display text-[10.5px] uppercase tracking-[0.1em]
        text-muted transition-colors
        group-hover/artifact:border-purple-300 group-hover/artifact:bg-purple-50
        group-hover/artifact:text-purple-700
      "
    >
      {KIND_GLYPH[kind]}
    </span>
  )
}

const KIND_GLYPH: Record<Kind, string> = {
  brief: 'BR',
  transcript: 'TR',
  memo: 'MM',
  citation: 'CT',
  opinion: 'OP',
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
