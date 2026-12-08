import { Link, type LinkOptions } from '@tanstack/react-router'
import { useAuth } from '@workos-inc/authkit-react'
import { useEffect, useRef, useState } from 'react'
import { isTempAuth } from '../../../lib/auth-token'
import { useUserStore } from '../../../stores/userStore'
import { StartHearingLink } from './StartHearingLink'
import { DisclosureIcon } from '../../../components/shared/icons'

interface MenuItem {
  label: string
  to: LinkOptions['to']
}

const items: MenuItem[] = [
  { label: 'Login', to: '/login' },
  { label: 'Register', to: '/register' },
]

export function GetStartedMenu() {
  const { user } = useAuth()
  // Temporary outage session counts as signed in (no WorkOS user while down).
  const storeUser = useUserStore((s) => s.user)
  const signedIn = Boolean(user || (storeUser && isTempAuth()))
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const closeTimer = useRef<number | null>(null)

  function clearCloseTimer() {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  function scheduleClose() {
    clearCloseTimer()
    closeTimer.current = window.setTimeout(() => setOpen(false), 140)
  }

  useEffect(() => clearCloseTimer, [])

  useEffect(() => {
    if (!open) return
    function handlePointer(e: MouseEvent) {
      if (!wrapperRef.current) return
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', handlePointer)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handlePointer)
      window.removeEventListener('keydown', handleKey)
    }
  }, [open])

  // Signed in: the Login/Register dropdown is replaced by a single button into
  // the workspace (the same 'demo' entry the Hero "Begin a hearing" CTA uses).
  if (signedIn) {
    return (
      <StartHearingLink
        className="
          inline-flex items-center gap-1.5 rounded-[6px]
          bg-ink px-3.5 py-1.5 text-[13px] text-bg
          tracking-[0.005em] transition-colors hover:bg-purple-700
        "
      >
        Enter The Bench
      </StartHearingLink>
    )
  }

  return (
    <div
      ref={wrapperRef}
      className="group/cta relative"
      onMouseEnter={() => {
        clearCloseTimer()
        setOpen(true)
      }}
      onMouseLeave={scheduleClose}
      data-open={open ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="
          inline-flex items-center gap-1.5 rounded-[6px]
          bg-ink px-3.5 py-1.5 text-[13px] text-bg
          tracking-[0.005em] transition-colors hover:bg-purple-700
        "
      >
        Get Started
        <span
          aria-hidden="true"
          className="flex transition-transform duration-200 group-data-[open=true]/cta:rotate-180"
        >
          <DisclosureIcon size={9} />
        </span>
      </button>

      {/* pt-2 acts as an invisible hover bridge between trigger and panel. */}
      <div
        className="
          pointer-events-none absolute right-0 top-full pt-2
          opacity-0 transition-opacity duration-150
          group-data-[open=true]/cta:pointer-events-auto
          group-data-[open=true]/cta:opacity-100
        "
      >
        <div
          role="menu"
          aria-label="Get started"
          className="
            min-w-[180px] overflow-hidden rounded-md
            border border-ink/[0.06] bg-bg/70 backdrop-blur-xl
            shadow-[0_16px_36px_-22px_rgba(26,22,37,0.12)]
            -translate-y-1 transition-transform duration-200 ease-out
            group-data-[open=true]/cta:translate-y-0
          "
        >
          {items.map((item) => (
            <Link
              key={item.label}
              to={item.to}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="
                group/item flex items-center justify-end
                px-4 py-2 text-sm text-text transition-colors
                hover:text-ink
              "
            >
              <span
                className="
                  relative
                  after:absolute after:left-0 after:-bottom-0.5 after:h-px after:w-full
                  after:origin-left after:scale-x-0 after:bg-purple-600
                  after:transition-transform after:duration-200
                  group-hover/item:after:scale-x-100
                "
              >
                {item.label}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
