import { Fragment } from 'react'
import type { Source } from '../../lib/sources'

interface FootnoteTextProps {
  text: string
  sources: Source[]
  className?: string
}

const PLACEHOLDER = /\{(\d+)\}/g

/** Renders a string that contains `{n}` placeholders. Each placeholder is
 *  resolved to the source whose `marker === n` and replaced with a `<sup>`
 *  carrying the full citation as its `title`. Unresolved placeholders are
 *  dropped silently, fixture authoring errors shouldn't break rendering. */
type Part = { kind: 'text'; value: string } | { kind: 'cite'; marker: number }

export function FootnoteText({ text, sources, className }: FootnoteTextProps) {
  const byMarker = new Map(sources.map((s) => [s.marker, s]))
  const parts: Part[] = []
  let lastIndex = 0

  for (const match of text.matchAll(PLACEHOLDER)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) {
      parts.push({ kind: 'text', value: text.slice(lastIndex, idx) })
    }
    const n = Number(match[1])
    if (Number.isFinite(n) && byMarker.has(n)) {
      parts.push({ kind: 'cite', marker: n })
    }
    lastIndex = idx + match[0].length
  }
  if (lastIndex < text.length) {
    parts.push({ kind: 'text', value: text.slice(lastIndex) })
  }

  return (
    <span className={className}>
      {parts.map((part, i) => {
        if (part.kind === 'text') return <Fragment key={i}>{part.value}</Fragment>
        const source = byMarker.get(part.marker)
        return (
          <sup
            key={i}
            title={source?.citation}
            className="ml-0.5 font-display text-[10px] tracking-[0.04em] text-purple-700"
          >
            {part.marker}
          </sup>
        )
      })}
    </span>
  )
}
