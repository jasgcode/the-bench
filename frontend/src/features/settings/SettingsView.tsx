import { useEffect, useState, type ReactNode } from 'react'
import { useUIStore, type Theme } from '../../stores/uiStore'
import { useUserStore } from '../../stores/userStore'
import { useAppSignOut } from '../../lib/useAppSignOut'
import { DisclosureIcon } from '../../components/shared/icons'
import { Checkbox } from '../../components/shared/Checkbox'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const SECTIONS = [
  { id: 'account', number: '01', label: 'Account' },
  { id: 'appearance', number: '02', label: 'Appearance' },
  { id: 'hearing', number: '03', label: 'Hearing' },
  { id: 'session', number: '04', label: 'Session' },
] as const

type SectionId = (typeof SECTIONS)[number]['id']

export function SettingsView() {
  const [activeId, setActiveId] = useState<SectionId>('account')

  useEffect(() => {
    // Active section = the topmost section whose top has crossed into the
    // upper band of the viewport. The rootMargin defines that band.
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const first = visible[0]
        if (first) setActiveId(first.target.id as SectionId)
      },
      { rootMargin: '-15% 0px -70% 0px', threshold: 0 },
    )
    SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id)
      if (el) observer.observe(el)
    })
    return () => observer.disconnect()
  }, [])

  function jumpTo(id: SectionId) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-12 py-12">
      <header className="flex flex-col gap-3">
        <span className="font-display text-[11px] uppercase tracking-[0.16em] text-muted">
          Settings
        </span>
        <h1 className="font-display text-4xl leading-tight text-ink">Bench preferences</h1>
        <p className="max-w-xl text-[15px] leading-relaxed text-text">
          Account, appearance, and the defaults you carry into every hearing.
        </p>
      </header>

      <div className="grid grid-cols-[220px_1fr] items-start gap-12">
        <SettingsNav activeId={activeId} onJump={jumpTo} />

        <div className="flex flex-col gap-14">
          <AccountSection />
          <AppearanceSection />
          <HearingSection />
          <SessionSection />
        </div>
      </div>
    </div>
  )
}

function SettingsNav({
  activeId,
  onJump,
}: {
  activeId: SectionId
  onJump: (id: SectionId) => void
}) {
  return (
    <nav aria-label="Settings sections" className="sticky top-8">
      <span className="block px-3 pb-3 font-display text-[11px] uppercase tracking-[0.14em] text-muted">
        On this page
      </span>
      <ul className="flex flex-col gap-0.5">
        {SECTIONS.map((s) => {
          const active = activeId === s.id
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onJump(s.id)}
                data-active={active ? 'true' : 'false'}
                className="
                  group/nav relative flex w-full items-center gap-3 rounded-md
                  px-3 py-2 text-left text-[13.5px] text-text transition-colors
                  hover:bg-purple-50 hover:text-ink
                  data-[active=true]:bg-purple-50 data-[active=true]:text-ink
                "
              >
                <span
                  aria-hidden="true"
                  className="
                    absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-purple-600
                    opacity-0 transition-opacity
                    group-data-[active=true]/nav:opacity-100
                  "
                />
                <span
                  className="
                    font-display text-[11px] tracking-[0.08em] text-muted transition-colors
                    group-data-[active=true]/nav:text-purple-600
                  "
                >
                  {s.number}
                </span>
                <span className="flex-1">{s.label}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function AccountSection() {
  const user = useUserStore((s) => s.user)
  const cloud = useUserStore((s) => s.cloud)
  const userError = useUserStore((s) => s.error)
  const updateProfile = useUserStore((s) => s.updateProfile)

  if (!user) {
    return (
      <Section
        id="account"
        eyebrow="01 · Account"
        title="Sign in to manage your account"
        description="Settings will populate once you're signed in."
      >
        <Row label="Status" hint="No active session on this device.">
          <PillButton>Sign in</PillButton>
        </Row>
      </Section>
    )
  }

  return (
    <Section
      id="account"
      eyebrow="01 · Account"
      title="Who you are on the record"
      description="The Bench attaches your display name to transcripts and briefs."
    >
      <Row label="Display name" hint="Attached to your transcripts.">
        <TextInput value={user.displayName} onChange={(v) => updateProfile({ displayName: v })} />
      </Row>
      <Row label="Email" hint="Used for sign-in and account recovery.">
        <span className="text-sm text-ink">{user.email}</span>
      </Row>
      <Row label="Role" hint="Assigned during The Bench alpha.">
        <span className="text-sm text-ink">{user.roleLabel}</span>
      </Row>
      <Row
        label="Saved hearings"
        hint={
          userError ??
          (cloud?.cosmos.status === 'configured'
            ? 'Your hearings are saved to your account.'
            : 'Hearings are kept on this server only (development).')
        }
      >
        <PillButton>{cloud?.cosmos.status === 'configured' ? 'Saving' : 'Local only'}</PillButton>
      </Row>
    </Section>
  )
}

function AppearanceSection() {
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  return (
    <Section
      id="appearance"
      eyebrow="02 · Appearance"
      title="The way the room is lit"
      description="Applies to every workspace mode."
    >
      <Row label="Theme">
        <SegmentedControl<Theme> value={theme} onChange={setTheme} options={THEMES} />
      </Row>
    </Section>
  )
}

function HearingSection() {
  const captionsEnabled = useUIStore((s) => s.captionsEnabled)
  const setCaptionsEnabled = useUIStore((s) => s.setCaptionsEnabled)
  return (
    <Section
      id="hearing"
      eyebrow="03 · Hearing"
      title="In the courtroom"
      description="How the bench comes across while you argue."
    >
      <Row
        label="Judge captions"
        hint="Show each question as subtitles over the judge, in step with the voice. Off by default."
      >
        <Checkbox
          checked={captionsEnabled}
          onChange={setCaptionsEnabled}
          aria-label="Show judge captions"
        />
      </Row>
    </Section>
  )
}

function SessionSection() {
  const user = useUserStore((s) => s.user)
  const signOut = useAppSignOut()

  return (
    <section id="session" className="flex scroll-mt-24 flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          04 · Session
        </span>
        <h2 className="font-display text-[22px] leading-tight text-ink">Leave the bench</h2>
      </header>
      <div className="flex items-center justify-between rounded-lg border border-border bg-bg px-6 py-4">
        <div className="min-w-0">
          <div className="text-[14px] text-ink">{user ? 'Sign out' : 'No active session'}</div>
          <div className="mt-0.5 text-[12.5px] text-muted">
            {user
              ? `End the current session on this device. Signed in as ${user.email}.`
              : 'There is no session to end on this device.'}
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          disabled={!user}
          className="
            inline-flex items-center rounded-[6px] border border-border bg-bg
            px-3.5 py-1.5 text-[13px] tracking-[0.005em] text-ink
            transition-colors hover:border-purple-200 hover:bg-purple-50
            disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-bg
          "
        >
          Sign out
        </button>
      </div>
    </section>
  )
}

// ───────── primitives ────────────────────────────────────────────────────────

function Section({
  id,
  eyebrow,
  title,
  description,
  collapsible = false,
  defaultOpen = true,
  children,
}: {
  id: string
  eyebrow: string
  title: string
  description?: string
  collapsible?: boolean
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  if (!collapsible) {
    return (
      <section id={id} className="flex scroll-mt-24 flex-col gap-5">
        <header className="flex flex-col gap-1.5">
          <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            {eyebrow}
          </span>
          <h2 className="font-display text-[22px] leading-tight text-ink">{title}</h2>
          {description && (
            <p className="max-w-xl text-[14px] leading-relaxed text-text">{description}</p>
          )}
        </header>
        <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-bg">
          {children}
        </div>
      </section>
    )
  }

  const bodyId = `${id}-body`
  return (
    <section
      id={id}
      data-open={open ? 'true' : 'false'}
      className="group/section flex scroll-mt-24 flex-col gap-5"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex items-start justify-between gap-4 text-left"
      >
        <header className="flex flex-col gap-1.5">
          <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            {eyebrow}
          </span>
          <h2 className="font-display text-[22px] leading-tight text-ink">{title}</h2>
          {description && (
            <p className="max-w-xl text-[14px] leading-relaxed text-text">{description}</p>
          )}
        </header>
        <span
          aria-hidden="true"
          className="
            mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md
            border border-ink/15 bg-bg text-muted transition-all
            group-data-[open=true]/section:rotate-180 group-data-[open=true]/section:text-ink
            hover:border-purple-300 hover:bg-purple-50 hover:text-ink
          "
        >
          <DisclosureIcon size={11} />
        </span>
      </button>
      <div
        id={bodyId}
        className="
          grid grid-rows-[0fr] transition-[grid-template-rows] duration-300 ease-out
          group-data-[open=true]/section:grid-rows-[1fr]
        "
      >
        <div className="overflow-hidden">
          <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-bg">
            {children}
          </div>
        </div>
      </div>
    </section>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-6 px-6 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] text-ink">{label}</div>
        {hint && <div className="mt-0.5 text-[12.5px] text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function TextInput({
  value,
  onChange,
  type = 'text',
}: {
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'email'
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="
        w-64 rounded-md border border-border bg-bg
        px-3 py-1.5 text-[13px] text-ink
        transition-colors hover:border-purple-200
        focus:border-purple-300 focus:outline-none
      "
    />
  )
}

function PillButton({ children }: { children: ReactNode }) {
  return (
    <button
      type="button"
      className="
        inline-flex items-center rounded-[6px] bg-ink px-3.5 py-1.5
        text-[13px] tracking-[0.005em] text-bg
        transition-colors hover:bg-purple-700
      "
    >
      {children}
    </button>
  )
}

function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
}) {
  return (
    <div className="inline-flex rounded-md border border-border bg-bg p-0.5">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            data-active={active ? 'true' : 'false'}
            className="
              rounded-[5px] px-3 py-1 text-[12.5px] tracking-[0.005em]
              text-muted transition-colors hover:text-ink
              data-[active=true]:bg-purple-50 data-[active=true]:text-ink
              data-[active=true]:ring-1 data-[active=true]:ring-purple-200/60
            "
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
