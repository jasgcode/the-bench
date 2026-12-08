import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

export interface RowMenuItem {
  label: string
  onClick: () => void
  icon?: ReactNode
  /** Insert a hairline divider above this item. */
  separator?: boolean
  /** Render as a destructive action with an in-menu confirmation step. */
  destructive?: boolean
  confirmLabel?: string
}

interface RowMenuProps {
  items: RowMenuItem[]
  /** Anchor the panel to the start or end edge of the trigger. */
  align?: 'start' | 'end'
  /** Notified when the menu opens or closes, useful for parents that
   *  want to keep hover-revealed siblings visible while the menu is open. */
  onOpenChange?: (open: boolean) => void
  className?: string
  ariaLabel?: string
}

export function RowMenu({
  items,
  align = 'end',
  onOpenChange,
  className = '',
  ariaLabel = 'More options',
}: RowMenuProps) {
  const [open, setOpen] = useState(false)
  const [confirmingLabel, setConfirmingLabel] = useState<string | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)

  const setOpenAndNotify = useCallback(
    (value: boolean) => {
      setOpen(value)
      if (!value) setConfirmingLabel(null)
      onOpenChange?.(value)
    },
    [onOpenChange],
  )

  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      if (!wrapperRef.current) return
      if (!wrapperRef.current.contains(e.target as Node)) {
        setOpenAndNotify(false)
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpenAndNotify(false)
      }
    }
    window.addEventListener('mousedown', handleClick)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleClick)
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, setOpenAndNotify])

  return (
    <div
      ref={wrapperRef}
      className={'relative ' + className}
      data-menu-open={open ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        data-active={open ? 'true' : 'false'}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpenAndNotify(!open)
        }}
        className="
          inline-flex h-6 w-6 items-center justify-center rounded
          text-muted transition-colors
          hover:bg-purple-50 hover:text-ink
          data-[active=true]:bg-purple-50 data-[active=true]:text-ink
        "
      >
        <KebabIcon />
      </button>

      {open && (
        <div
          role="menu"
          className={
            'absolute top-full z-50 mt-1 min-w-[170px] overflow-hidden ' +
            'rounded-md border border-ink/15 bg-bg ' +
            'shadow-[0_8px_24px_-8px_rgba(26,22,37,0.18)] ' +
            (align === 'end' ? 'right-0' : 'left-0')
          }
        >
          <ul className="py-1">
            {items.map((item) => (
              <Fragment key={item.label}>
                {item.separator && (
                  <li aria-hidden="true" className="my-1 border-t border-border" />
                )}
                <li>
                  <MenuItemButton
                    item={item}
                    confirming={confirmingLabel === item.label}
                    onConfirming={() => setConfirmingLabel(item.label)}
                    onCancelConfirming={() => setConfirmingLabel(null)}
                    onCommit={() => {
                      setOpenAndNotify(false)
                      item.onClick()
                    }}
                  />
                </li>
              </Fragment>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function MenuItemButton({
  item,
  confirming,
  onConfirming,
  onCancelConfirming,
  onCommit,
}: {
  item: RowMenuItem
  confirming: boolean
  onConfirming: () => void
  onCancelConfirming: () => void
  onCommit: () => void
}) {
  const destructive = item.destructive === true
  const label = confirming ? (item.confirmLabel ?? 'Confirm delete') : item.label

  return (
    <button
      type="button"
      role="menuitem"
      data-destructive={destructive ? 'true' : 'false'}
      data-confirming={confirming ? 'true' : 'false'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (destructive && !confirming) {
          onConfirming()
          return
        }
        onCommit()
      }}
      onMouseLeave={() => {
        if (confirming) onCancelConfirming()
      }}
      className="
        group/menuitem flex w-full items-center gap-2.5 px-3 py-1.5
        text-left text-[13px] text-text transition-[background-color,color,transform]
        duration-150 ease-out hover:translate-x-0.5 hover:bg-purple-50 hover:text-ink
        data-[destructive=true]:text-red-700 data-[destructive=true]:hover:bg-red-50
        data-[confirming=true]:bg-red-50 data-[confirming=true]:text-red-800
      "
    >
      <span
        aria-hidden="true"
        className="
          inline-flex h-4 w-4 shrink-0 items-center justify-center text-muted
          transition-[color,transform] duration-150 ease-out
          group-data-[destructive=true]/menuitem:text-red-600
          group-data-[confirming=true]/menuitem:scale-105
        "
      >
        {item.icon ?? (destructive ? <TrashIcon /> : null)}
      </span>
      <span className="flex-1">{label}</span>
    </button>
  )
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path
        d="M4.25 5.25v5M7 5.25v5M9.75 5.25v5M3.2 3.25h7.6M5.4 3.25l.45-1h2.3l.45 1M4 3.25h6l-.35 8.35a1.1 1.1 0 0 1-1.1 1.05h-3.1a1.1 1.1 0 0 1-1.1-1.05L4 3.25Z"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.2"
      />
    </svg>
  )
}

function KebabIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="2" r="1" fill="currentColor" />
      <circle cx="6" cy="6" r="1" fill="currentColor" />
      <circle cx="6" cy="10" r="1" fill="currentColor" />
    </svg>
  )
}
