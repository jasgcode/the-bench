import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, beforeEach } from 'vitest'

import { BenchDeliberationPanel } from './BenchDeliberationPanel'
import { useHearingSessionStore } from '../hooks/useHearingSession'

const ROUND = {
  id: 'round-1',
  timestamp: '2026-08-29T14:35:00Z',
  candidates: [
    {
      agentId: 'a',
      agentName: 'Clarification',
      color: '#F97316',
      question: 'What is the standard of review?',
      selected: false,
    },
    {
      agentId: 'b',
      agentName: 'Precedent',
      color: '#7C3AED',
      question: 'How do you reconcile Skoien?',
      selected: true,
      questionType: 'counter',
    },
  ],
}

describe('BenchDeliberationPanel', () => {
  beforeEach(() => {
    useHearingSessionStore.setState({ deliberations: { h1: [ROUND] }, sessions: {} })
  })

  it('opens on the spoken judge and shows one question at a time', () => {
    render(<BenchDeliberationPanel id="h1" />)

    // The spoken judge is the one the user just heard, so it is the default.
    expect(screen.getByText('How do you reconcile Skoien?')).toBeInTheDocument()
    expect(screen.queryByText('What is the standard of review?')).toBeNull()
    expect(screen.getByRole('tab', { name: /Precedent/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('switches to another judge without showing both', () => {
    render(<BenchDeliberationPanel id="h1" />)

    fireEvent.click(screen.getByRole('tab', { name: /Clarification/ }))

    expect(screen.getByText('What is the standard of review?')).toBeInTheDocument()
    expect(screen.queryByText('How do you reconcile Skoien?')).toBeNull()
  })

  it('renders nothing until a round exists; the wait strip lives in the live view', () => {
    useHearingSessionStore.setState({
      deliberations: {},
      sessions: {
        h1: {
          questioningMode: 'full_accuracy',
          panelAgents: [
            { id: 'a', name: 'Clarification' },
            { id: 'b', name: 'Precedent' },
          ],
        },
      } as never,
    })

    const { container } = render(<BenchDeliberationPanel id="h1" />)

    expect(container).toBeEmptyDOMElement()
  })
})
