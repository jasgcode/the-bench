interface PinButtonProps {
  pinned: boolean
  onToggle: () => void
  className?: string
}

export function PinButton({ pinned, onToggle, className = '' }: PinButtonProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onToggle()
      }}
      aria-label={pinned ? 'Unpin' : 'Pin'}
      aria-pressed={pinned}
      data-pinned={pinned ? 'true' : 'false'}
      className={
        'inline-flex h-6 w-6 items-center justify-center rounded ' +
        'text-muted transition-colors ' +
        'hover:bg-purple-50 hover:text-ink ' +
        'data-[pinned=true]:text-purple-600 data-[pinned=true]:hover:text-purple-700 ' +
        className
      }
    >
      {pinned ? <PinFilled /> : <PinOutline />}
    </button>
  )
}

function PinOutline() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
      <rect
        x="3"
        y="1.5"
        width="8"
        height="5"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
      />
      <line
        x1="7"
        y1="6.5"
        x2="7"
        y2="12"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

function PinFilled() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="3" y="1.5" width="8" height="5" rx="1" fill="currentColor" />
      <line
        x1="7"
        y1="6.5"
        x2="7"
        y2="12"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}
