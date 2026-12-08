import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { UsageMeter } from './UsageMeter'

describe('UsageMeter', () => {
  // The separator rule is part of this component, so an empty render must be
  // empty down to the border: the sidebar stacks the account card directly
  // beneath it, and a stray rule there shows up as a double line.
  it.each([true, false])('renders nothing with no counters (unlimited: %s)', (unlimited) => {
    const { container } = render(
      <UsageMeter usage={{ unlimited, window: '2026-07', resets_at: '', counters: [] }} />,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('shows used and limit per action', () => {
    render(
      <UsageMeter
        usage={{
          unlimited: false,
          window: '2026-07',
          resets_at: '2026-08-01T00:00:00Z',
          counters: [{ action: 'hearing', used: 3, limit: 20 }],
        }}
      />,
    )

    expect(screen.getByText(/3\s*\/\s*20/)).toBeInTheDocument()
  })
})
