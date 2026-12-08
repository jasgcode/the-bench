import { Link, type LinkOptions } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DisclosureIcon } from './icons'

interface NavLeaf {
  label: string
  to: LinkOptions['to']
}

interface NavGroup {
  label: string
  items: NavLeaf[]
}

type NavItem = NavLeaf | NavGroup

interface NavbarProps {
  links?: NavItem[]
  children?: ReactNode
}

function isGroup(item: NavItem): item is NavGroup {
  return 'items' in item
}

// TODO: replace `hidden md:flex` with a hamburger menu when small viewports
// need access to the middle nav. Right slot stays visible at all sizes.
export function Navbar({ links, children }: NavbarProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const navRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (openIndex === null) return
    function handlePointer(e: MouseEvent) {
      if (!navRef.current) return
      if (!navRef.current.contains(e.target as Node)) setOpenIndex(null)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenIndex(null)
    }
    window.addEventListener('mousedown', handlePointer)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handlePointer)
      window.removeEventListener('keydown', handleKey)
    }
  }, [openIndex])

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-bg/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center px-6">
        <Link to="/" className="text-ink uppercase font-extrabold text-[13px] tracking-[0.18em]">
          THE BENCH
        </Link>

        <div className="ml-auto flex items-center gap-8">
          {links && links.length > 0 && (
            <nav ref={navRef} aria-label="Primary" className="hidden md:block">
              <ul className="flex items-stretch h-16 gap-8">
                {links.map((item, i) => (
                  <li
                    key={isGroup(item) ? item.label : `${String(item.to)}-${item.label}`}
                    className="flex items-center"
                  >
                    {isGroup(item) ? (
                      <NavDropdown
                        group={item}
                        open={openIndex === i}
                        onOpen={() => setOpenIndex(i)}
                        onClose={() => setOpenIndex((curr) => (curr === i ? null : curr))}
                        onToggle={() => setOpenIndex(openIndex === i ? null : i)}
                      />
                    ) : (
                      <Link
                        to={item.to}
                        className="
                          relative text-sm text-text transition-colors hover:text-ink
                          after:absolute after:left-0 after:-bottom-1 after:h-px after:w-full
                          after:origin-left after:scale-x-0 after:bg-purple-600
                          after:transition-transform after:duration-200
                          hover:after:scale-x-100
                        "
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {children && <div className="flex items-center gap-4">{children}</div>}
        </div>
      </div>
    </header>
  )
}

interface NavDropdownProps {
  group: NavGroup
  open: boolean
  onOpen: () => void
  onClose: () => void
  onToggle: () => void
}

function NavDropdown({ group, open, onOpen, onClose, onToggle }: NavDropdownProps) {
  const closeTimer = useRef<number | null>(null)

  function clearCloseTimer() {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  function scheduleClose() {
    clearCloseTimer()
    closeTimer.current = window.setTimeout(onClose, 140)
  }

  useEffect(() => clearCloseTimer, [])

  return (
    <div
      className="group/nav relative flex h-full items-center"
      onMouseEnter={() => {
        clearCloseTimer()
        onOpen()
      }}
      onMouseLeave={scheduleClose}
      data-open={open ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
        className="
          inline-flex items-center gap-1.5 text-sm text-text transition-colors
          hover:text-ink group-data-[open=true]/nav:text-ink
        "
      >
        <span
          className="
            relative
            after:absolute after:left-0 after:-bottom-1 after:h-px after:w-full
            after:origin-left after:scale-x-0 after:bg-purple-600
            after:transition-transform after:duration-200
            group-hover/nav:after:scale-x-100
            group-data-[open=true]/nav:after:scale-x-100
          "
        >
          {group.label}
        </span>
        <span
          aria-hidden="true"
          className="flex transition-transform duration-200 group-data-[open=true]/nav:rotate-180"
        >
          <DisclosureIcon size={10} />
        </span>
      </button>

      {/* Compact panel anchored under the trigger. pt-2 acts as an invisible
          hover bridge between trigger and panel. */}
      <div
        className="
          pointer-events-none absolute right-0 top-full pt-2
          opacity-0 transition-opacity duration-150
          group-data-[open=true]/nav:pointer-events-auto
          group-data-[open=true]/nav:opacity-100
        "
      >
        <div
          role="menu"
          aria-label={group.label}
          className="
            min-w-[200px] overflow-hidden rounded-md
            border border-ink/[0.06] bg-bg/70 backdrop-blur-xl
            shadow-[0_16px_36px_-22px_rgba(26,22,37,0.12)]
            -translate-y-1 transition-transform duration-200 ease-out
            group-data-[open=true]/nav:translate-y-0
          "
        >
          <ul className="py-1">
            {group.items.map((item) => (
              <li key={`${String(item.to)}-${item.label}`}>
                <Link
                  to={item.to}
                  role="menuitem"
                  onClick={onClose}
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
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
