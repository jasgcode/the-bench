import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@workos-inc/authkit-react'
import { useUsage } from '../../api/hooks/useUsage'
import { FeedbackModal } from '../../features/feedback/FeedbackModal'
import { useHistoryStore, type HistoryBucket, type HistoryEntry } from '../../stores/historyStore'
import { useUIStore, type WorkspaceMode } from '../../stores/uiStore'
import { useUserStore, type CurrentUser } from '../../stores/userStore'
import { PinButton } from './PinButton'
import { useAppSignOut } from '../../lib/useAppSignOut'
import { RowMenu, type RowMenuItem } from './RowMenu'
import { UsageMeter } from './UsageMeter'

const BUCKET_ORDER: HistoryBucket[] = [
  'today',
  'yesterday',
  'previous-7-days',
  'previous-30-days',
  'older',
]

const BUCKET_LABELS: Record<HistoryBucket, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  'previous-7-days': 'Previous 7 days',
  'previous-30-days': 'Previous 30 days',
  older: 'Older',
}

const MODE_LABELS: Record<WorkspaceMode, string> = {
  hearing: 'Hearing',
  research: 'Research',
  'judge-search': 'Judges',
  socratic: 'Socratic',
}

const MODES: WorkspaceMode[] = ['hearing', 'research', 'judge-search', 'socratic']

const NEW_ITEM_LABELS: Record<WorkspaceMode, string> = {
  hearing: 'New hearing',
  research: 'New research',
  'judge-search': 'New search',
  socratic: 'New Socratic session',
}

interface HistoryGroup {
  key: string
  label: string
  entries: HistoryEntry[]
}

export function Sidebar() {
  const open = useUIStore((s) => s.sidebarOpen)
  const toggle = useUIStore((s) => s.toggleSidebar)
  const mode = useUIStore((s) => s.workspaceMode)
  const setMode = useUIStore((s) => s.setWorkspaceMode)
  const user = useUserStore((s) => s.user)
  const hydrationStatus = useUserStore((s) => s.hydrationStatus)
  const entries = useHistoryStore((s) => s.byMode[mode])
  const createDraft = useHistoryStore((s) => s.createDraft)
  const navigate = useNavigate()
  const location = useLocation()
  const usage = useUsage(Boolean(user))
  const [feedbackOpen, setFeedbackOpen] = useState(false)

  const setOpen = useUIStore((s) => s.setSidebarOpen)

  // Below the md breakpoint the rail overlays the content, so an expanded
  // sidebar would cover the whole screen. Collapse it on load and whenever the
  // viewport crosses into narrow, but leave it alone while the user stays
  // there so opening it does not immediately undo itself.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const narrow = window.matchMedia('(max-width: 767px)')
    if (narrow.matches) setOpen(false)
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false)
    }
    narrow.addEventListener('change', onChange)
    return () => narrow.removeEventListener('change', onChange)
  }, [setOpen])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      // Ctrl+Shift+S (or Cmd+Shift+S on Mac) toggles the sidebar.
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.shiftKey && (e.key === 'S' || e.key === 's')) {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [toggle])

  function handleModeChange(next: WorkspaceMode) {
    if (next === mode) return
    setMode(next)
    // Toggling INTO any mode lands on a fresh entry of that mode. The
    // corresponding view's unmount cleanup reaps entries that the user
    // never actually touched.
    const id = createDraft(next)
    if (next === 'socratic') {
      void navigate({ to: '/socratic/$id', params: { id } })
    } else {
      void navigate({ to: '/hearing/$id', params: { id } })
    }
  }

  const pinnedEntries = entries.filter((e) => e.pinned)
  const groups: HistoryGroup[] = [
    ...(pinnedEntries.length > 0
      ? [{ key: 'pinned', label: 'Pinned', entries: pinnedEntries }]
      : []),
    ...BUCKET_ORDER.map((bucket) => ({
      key: bucket,
      label: BUCKET_LABELS[bucket],
      entries: entries.filter((h) => !h.pinned && h.bucket === bucket),
    })).filter((g) => g.entries.length > 0),
  ]

  return (
    <>
      {/* Expanded over the content on a phone, so tapping the page closes it
          the way any drawer does. */}
      {open && (
        <button
          type="button"
          aria-label="Close the workspace sidebar"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-ink/25 md:hidden"
        />
      )}
      <aside
        data-open={open ? 'true' : 'false'}
        aria-label="Workspace"
        className="
          z-40 flex h-svh shrink-0 flex-col
          border-r border-ink/15 bg-rail
          w-[64px] data-[open=true]:w-[280px]
          transition-[width] duration-300 ease-out
          md:sticky md:top-0
          max-md:fixed max-md:inset-y-0 max-md:left-0
          max-md:data-[open=true]:shadow-[0_0_40px_-8px_rgba(26,22,37,0.35)]
        "
      >
        <SidebarHeader open={open} onToggle={toggle} />

        <div className="flex flex-col gap-2 px-3 pt-3">
          <NewItemButton open={open} mode={mode} />
          {user && <FeedbackButton open={open} onClick={() => setFeedbackOpen(true)} />}
          <SidebarArtifacts open={open} />
          {open && <ModeToggle open={open} mode={mode} onChange={handleModeChange} />}
        </div>

        <nav
          aria-label={`${MODE_LABELS[mode]} history`}
          className="
          mt-4 flex-1 overflow-y-auto px-3 pb-3
          opacity-0 transition-opacity duration-200
          data-[open=true]:opacity-100
        "
          data-open={open ? 'true' : 'false'}
        >
          {groups.map((group) => (
            <div key={group.key} className="mb-5">
              <div className="px-2 pb-1.5 font-display text-[10.5px] uppercase tracking-[0.14em] text-muted">
                {group.label}
              </div>
              <ul className="flex flex-col">
                {group.entries.map((entry) => (
                  <li key={entry.id}>
                    <HistoryItemLink mode={mode} entry={entry} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {open && user && usage.data && <UsageMeter usage={usage.data} />}

        {hydrationStatus === 'loading' ? (
          <SidebarSkeleton open={open} />
        ) : user ? (
          <SidebarUserCard user={user} open={open} />
        ) : (
          <SidebarSignIn open={open} />
        )}
      </aside>
      {feedbackOpen && (
        <FeedbackModal
          open={feedbackOpen}
          route={location.pathname}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </>
  )
}

function SidebarArtifacts({ open }: { open: boolean }) {
  return (
    <div
      data-open={open ? 'true' : 'false'}
      aria-label="Artifacts coming after the alpha"
      aria-disabled="true"
      title="Artifacts are not included in the hearing-only alpha"
      className="
        group/artifacts mx-auto flex h-8 items-center rounded-md
        cursor-not-allowed border border-ink/10 bg-bg text-[13px] text-muted opacity-70
        data-[open=true]:w-full data-[open=true]:gap-2.5 data-[open=true]:px-3
        data-[open=false]:w-8 data-[open=false]:justify-center
      "
    >
      <ArtifactsIcon />
      <span
        className="
          flex-1 truncate text-left
          group-data-[open=false]/artifacts:hidden
        "
      >
        Artifacts · later
      </span>
    </div>
  )
}

function ArtifactsIcon() {
  // Archive box: a lidded crate with a center pull, reads as a kept,
  // preserved collection rather than a single page.
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      className="shrink-0 text-ink transition-colors group-hover/artifacts:text-purple-700 group-[.is-active]/artifacts:text-purple-700"
    >
      <rect
        x="1.5"
        y="2"
        width="11"
        height="3"
        rx="0.6"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
      />
      <path
        d="M2.5 5v6.5h9V5"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        strokeLinejoin="round"
      />
      <line
        x1="5.5"
        y1="7.75"
        x2="8.5"
        y2="7.75"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

function SidebarSkeleton({ open }: { open: boolean }) {
  return (
    <div className="flex justify-center border-t border-border p-3">
      <div
        data-open={open ? 'true' : 'false'}
        className="
          flex items-center gap-3
          data-[open=true]:w-full data-[open=true]:p-2
          data-[open=false]:h-9 data-[open=false]:w-9 data-[open=false]:justify-center
        "
      >
        <span className="inline-flex h-8 w-8 animate-pulse shrink-0 items-center justify-center rounded-full bg-ink/10" />
        {open && (
          <span className="flex flex-1 flex-col gap-1.5">
            <span className="h-3 w-24 animate-pulse rounded bg-ink/10" />
            <span className="h-2.5 w-16 animate-pulse rounded bg-ink/10" />
          </span>
        )}
      </div>
    </div>
  )
}

function SidebarSignIn({ open }: { open: boolean }) {
  const { signIn } = useAuth()
  const handleSignIn = useCallback(() => signIn(), [signIn])
  return (
    <div className="flex justify-center border-t border-border p-3">
      <button
        type="button"
        onClick={handleSignIn}
        data-open={open ? 'true' : 'false'}
        aria-label="Sign in"
        className="
          group/signin flex items-center gap-3 rounded-md
          text-left text-[13.5px] text-text transition-colors
          hover:bg-purple-50 hover:text-ink
          data-[open=true]:w-full data-[open=true]:p-2
          data-[open=false]:h-9 data-[open=false]:w-9 data-[open=false]:justify-center
        "
      >
        <span
          aria-hidden="true"
          className="
            inline-flex h-8 w-8 shrink-0 items-center justify-center
            rounded-full border border-ink/15 bg-bg text-muted
            transition-colors group-hover/signin:border-purple-300 group-hover/signin:text-ink
          "
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="7" cy="5.5" r="2.25" stroke="currentColor" strokeWidth="1.4" fill="none" />
            <path
              d="M2.5 12c.6-2 2.4-3 4.5-3s3.9 1 4.5 3"
              stroke="currentColor"
              strokeWidth="1.4"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span
          className="
            min-w-0 flex-1 truncate
            group-data-[open=false]/signin:hidden
          "
        >
          Sign in
        </span>
      </button>
    </div>
  )
}

function SettingsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 4h11M2.5 8h11M2.5 12h11"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle
        cx="5"
        cy="4"
        r="1.6"
        fill="var(--color-bg)"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle
        cx="10"
        cy="8"
        r="1.6"
        fill="var(--color-bg)"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle
        cx="6"
        cy="12"
        r="1.6"
        fill="var(--color-bg)"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  )
}

function SidebarHeader({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div
      className={
        'flex h-16 shrink-0 items-center border-b border-border px-3 ' +
        (open ? 'justify-between gap-2' : 'justify-center')
      }
    >
      {open && (
        <Link
          to="/"
          className="
            overflow-hidden whitespace-nowrap text-ink
            font-extrabold text-[12px] uppercase tracking-[0.18em]
          "
        >
          THE BENCH
        </Link>
      )}
      <button
        type="button"
        onClick={onToggle}
        aria-label={open ? 'Collapse sidebar' : 'Expand sidebar'}
        aria-expanded={open}
        className="
          inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md
          text-muted transition-colors hover:bg-purple-50 hover:text-ink
        "
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"
            stroke="currentColor"
            strokeWidth="1.4"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  )
}

function NewItemButton({ open, mode }: { open: boolean; mode: WorkspaceMode }) {
  const navigate = useNavigate()
  const createDraft = useHistoryStore((s) => s.createDraft)

  const label = NEW_ITEM_LABELS[mode]
  function handleClick() {
    const id = createDraft(mode)
    if (mode === 'socratic') {
      void navigate({ to: '/socratic/$id', params: { id } })
    } else {
      void navigate({ to: '/hearing/$id', params: { id } })
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={label}
      data-open={open ? 'true' : 'false'}
      className="
        group/new mx-auto flex h-8 items-center rounded-md
        border border-ink/15 bg-bg text-[13px] text-ink
        transition-colors hover:border-purple-300 hover:bg-purple-50
        active:bg-purple-100
        data-[open=true]:w-full data-[open=true]:gap-2.5 data-[open=true]:px-3
        data-[open=false]:w-8 data-[open=false]:justify-center
      "
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        aria-hidden="true"
        className="shrink-0 text-ink transition-colors group-hover/new:text-purple-700"
      >
        <path d="M7 2.5v9M2.5 7h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <span
        className="
          flex-1 truncate text-left
          group-data-[open=false]/new:hidden
        "
      >
        {label}
      </span>
    </button>
  )
}

function FeedbackButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Give feedback"
      aria-haspopup="dialog"
      data-open={open ? 'true' : 'false'}
      className="
        group/feedback mx-auto flex h-8 items-center rounded-md
        border border-ink/15 bg-bg text-[13px] text-ink
        transition-colors hover:border-purple-300 hover:bg-purple-50
        active:bg-purple-100
        data-[open=true]:w-full data-[open=true]:gap-2.5 data-[open=true]:px-3
        data-[open=false]:w-8 data-[open=false]:justify-center
      "
    >
      <FeedbackIcon />
      <span
        className="
          flex-1 truncate text-left
          group-data-[open=false]/feedback:hidden
        "
      >
        Give feedback
      </span>
    </button>
  )
}

function FeedbackIcon() {
  // Speech bubble: a rounded comment card with a bottom-left tail, reads as
  // "tell us something" rather than navigation or storage.
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      className="shrink-0 text-ink transition-colors group-hover/feedback:text-purple-700"
    >
      <path
        d="M11.5 4.6c0-.94-.76-1.7-1.7-1.7H4.2c-.94 0-1.7.76-1.7 1.7v3.3c0 .94.76 1.7 1.7 1.7h.55v1.85c0 .33.38.52.64.32l2.3-1.77c.13-.1.3-.16.47-.16h1.64c.94 0 1.7-.76 1.7-1.7V4.6z"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function ModeToggle({
  open,
  mode,
  onChange,
}: {
  open: boolean
  mode: WorkspaceMode
  onChange: (mode: WorkspaceMode) => void
}) {
  return (
    <div
      role="tablist"
      aria-label="Workspace mode"
      data-open={open ? 'true' : 'false'}
      className="
        relative grid h-9 grid-cols-4 overflow-hidden rounded-md
        border border-ink/20 bg-bg
        opacity-0 transition-opacity duration-200
        data-[open=true]:opacity-100
      "
    >
      {MODES.map((m, i) => {
        const active = m === mode
        return (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={open ? 0 : -1}
            onClick={() => onChange(m)}
            data-active={active ? 'true' : 'false'}
            className={
              'relative inline-flex items-center justify-center ' +
              'text-[12px] tracking-[0.002em] transition-colors ' +
              'text-muted hover:bg-purple-50/60 hover:text-ink ' +
              'data-[active=true]:bg-ink data-[active=true]:text-bg ' +
              'data-[active=true]:hover:bg-ink ' +
              (i > 0 ? 'border-l border-ink/15' : '')
            }
          >
            {MODE_LABELS[m]}
          </button>
        )
      })}
    </div>
  )
}

function HistoryItemLink({ mode, entry }: { mode: WorkspaceMode; entry: HistoryEntry }) {
  const togglePin = useHistoryStore((s) => s.togglePin)
  const renameEntry = useHistoryStore((s) => s.rename)
  const removeEntry = useHistoryStore((s) => s.remove)
  const setWorkspaceMode = useUIStore((s) => s.setWorkspaceMode)
  const currentMode = useUIStore((s) => s.workspaceMode)
  const [menuOpen, setMenuOpen] = useState(false)

  const linkClass = `
    group/item relative block rounded-md px-2 py-1.5 pr-14
    text-[13.5px] text-text transition-colors
    hover:bg-purple-50 hover:text-ink
    [&.active]:bg-purple-50 [&.active]:text-ink
  `

  const menuItems: RowMenuItem[] = [
    {
      label: entry.pinned ? 'Unpin' : 'Pin to top',
      onClick: () => togglePin(mode, entry.id),
    },
    {
      label: 'Rename',
      onClick: () => {
        const next = window.prompt('Rename', entry.title)
        if (next != null && next.trim().length > 0) {
          renameEntry(mode, entry.id, next.trim())
        }
      },
    },
    {
      label: 'Copy link',
      onClick: () => {
        void navigator.clipboard?.writeText(`bench://${mode}/${entry.id}`).catch(() => {})
      },
    },
    {
      label: 'Delete',
      separator: true,
      destructive: true,
      onClick: () => removeEntry(mode, entry.id),
    },
  ]

  return (
    <div
      className="group/row relative"
      data-actions-visible={menuOpen || entry.pinned ? 'true' : 'false'}
    >
      {mode === 'socratic' ? (
        <Link
          to="/socratic/$id"
          params={{ id: entry.id }}
          onClick={() => {
            if (mode !== currentMode) setWorkspaceMode(mode)
          }}
          className={linkClass}
          activeProps={{ className: 'active' }}
        >
          <ActiveAccent />
          <span className="block truncate">{entry.title}</span>
        </Link>
      ) : (
        <Link
          to="/hearing/$id"
          params={{ id: entry.id }}
          onClick={() => {
            // The /hearing/$id route dispatches between the legacy workspace
            // views by workspaceMode, so opening a row also switches the mode.
            if (mode !== currentMode) setWorkspaceMode(mode)
          }}
          className={linkClass}
          activeProps={{ className: 'active' }}
        >
          <ActiveAccent />
          <span className="block truncate">{entry.title}</span>
        </Link>
      )}

      <div
        className="
          absolute inset-y-0 right-1 flex items-center gap-0.5
          opacity-0 transition-opacity duration-150
          group-hover/row:opacity-100
          group-data-[actions-visible=true]/row:opacity-100
        "
      >
        <PinButton pinned={entry.pinned} onToggle={() => togglePin(mode, entry.id)} />
        <RowMenu items={menuItems} onOpenChange={setMenuOpen} />
      </div>
    </div>
  )
}

function ActiveAccent() {
  return (
    <span
      aria-hidden="true"
      className="
        absolute left-0 top-2 bottom-2 w-0.5 rounded-full
        bg-purple-600 opacity-0 transition-opacity
        group-[.active]/item:opacity-100
      "
    />
  )
}

function SidebarUserCard({ user, open }: { user: CurrentUser; open: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const signOut = useAppSignOut()

  useEffect(() => {
    if (!menuOpen) return
    function handleClick(e: MouseEvent) {
      if (!wrapperRef.current) return
      if (!wrapperRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('mousedown', handleClick)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleClick)
      window.removeEventListener('keydown', handleKey)
    }
  }, [menuOpen])

  return (
    <div ref={wrapperRef} className="relative flex justify-center border-t border-border p-3">
      <button
        type="button"
        data-open={open ? 'true' : 'false'}
        onClick={() => setMenuOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Account: ${user.displayName}`}
        className="
          group/user flex items-center gap-3 rounded-md
          text-left transition-colors hover:bg-purple-50
          data-[open=true]:w-full data-[open=true]:p-2
          data-[open=false]:h-9 data-[open=false]:w-9 data-[open=false]:justify-center
        "
      >
        <span
          aria-hidden="true"
          className="
            inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full
            bg-ink text-[11px] font-medium tracking-[0.04em] text-bg
          "
        >
          {user.initials}
        </span>
        <span
          className="
            min-w-0 flex-1 overflow-hidden
            group-data-[open=false]/user:hidden
          "
        >
          <span className="block truncate text-[13.5px] text-ink">{user.displayName}</span>
          <span className="block truncate font-display text-[10.5px] uppercase tracking-[0.12em] text-muted">
            {user.roleLabel}
          </span>
        </span>
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label={`Account menu for ${user.displayName}`}
          className="
            absolute bottom-full left-3 z-50 mb-1 min-w-[200px]
            overflow-hidden rounded-md
            border border-ink/15 bg-bg
            shadow-[0_-16px_36px_-22px_rgba(26,22,37,0.18)]
          "
        >
          <ul className="py-1">
            <li>
              <Link
                to="/settings"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                activeProps={{ className: 'is-active' }}
                className="
                  group/menuitem flex w-full items-center gap-3 px-3 py-2
                  text-[13px] text-text transition-colors
                  hover:bg-purple-50 hover:text-ink
                  [&.is-active]:bg-purple-50 [&.is-active]:text-ink
                "
              >
                <span
                  aria-hidden="true"
                  className="text-muted transition-colors group-hover/menuitem:text-ink group-[.is-active]/menuitem:text-ink"
                >
                  <SettingsIcon />
                </span>
                <span>Settings</span>
              </Link>
            </li>
            <li aria-hidden="true" className="my-1 border-t border-border" />
            <li>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  signOut()
                }}
                className="
                  group/menuitem flex w-full items-center gap-3 px-3 py-2
                  text-left text-[13px] text-text transition-colors
                  hover:bg-purple-50 hover:text-ink
                "
              >
                <span
                  aria-hidden="true"
                  className="text-muted transition-colors group-hover/menuitem:text-ink"
                >
                  <SignOutIcon />
                </span>
                <span>Sign out</span>
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  )
}

function SignOutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M9 12H3V4h6"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 8h7m-2-2 2 2-2 2"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
