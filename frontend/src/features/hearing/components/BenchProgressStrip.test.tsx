import { render, screen } from '@testing-library/react'
import { describe, expect, it, beforeEach } from 'vitest'

import { BenchProgressStrip } from './BenchProgressStrip'
import { useHearingSessionStore } from '../hooks/useHearingSession'

const PANEL = [
  { id: 'a', name: 'Clarification' },
  { id: 'b', name: 'Precedent' },
]

function seedSession(benchProgress?: unknown) {
  useHearingSessionStore.setState({
    sessions: {
      h1: {
        questioningMode: 'full_accuracy',
        panelAgents: PANEL,
        benchProgress,
      },
    } as never,
  })
}

describe('BenchProgressStrip', () => {
  beforeEach(() => {
    useHearingSessionStore.setState({ sessions: {} })
  })

  it('lists the seated bench while counsel speaks, nobody answered yet', () => {
    seedSession()

    render(<BenchProgressStrip id="h1" />)

    expect(screen.getByText('The bench is listening')).toBeInTheDocument()
    expect(screen.getByText('0 of 2 completed')).toBeInTheDocument()
    expect(screen.getByText('Clarification').closest('li')).toHaveAttribute('data-state', 'waiting')
    expect(screen.getByText('Precedent').closest('li')).toHaveAttribute('data-state', 'waiting')
  })

  it('is gone once the hearing has ended, so it never says the bench is listening', () => {
    useHearingSessionStore.setState({
      sessions: {
        h1: { questioningMode: 'full_accuracy', panelAgents: PANEL, ended: true },
      } as never,
    })

    const { container } = render(<BenchProgressStrip id="h1" />)

    expect(container).toBeEmptyDOMElement()
  })

  it('shows nothing outside full accuracy, where no panel wait exists', () => {
    useHearingSessionStore.setState({
      sessions: { h1: { questioningMode: 'balanced', panelAgents: PANEL } } as never,
    })

    const { container } = render(<BenchProgressStrip id="h1" />)

    expect(container).toBeEmptyDOMElement()
  })

  it('marks only the agent whose completion event arrived', () => {
    seedSession({ kind: 'evaluating', completedAgentIds: ['a'] })

    render(<BenchProgressStrip id="h1" />)

    expect(screen.getByText('The bench is considering')).toBeInTheDocument()
    expect(screen.getByText('1 of 2 completed')).toBeInTheDocument()
    expect(screen.getByText('Clarification').closest('li')).toHaveAttribute(
      'data-state',
      'completed',
    )
    expect(screen.getByText('Clarification').closest('li')).toHaveAttribute(
      'data-completion-order',
      '1',
    )
    expect(screen.getByText('Precedent').closest('li')).toHaveAttribute('data-state', 'waiting')
  })

  it('preserves the exact completion order independently of panel order', () => {
    seedSession({ kind: 'evaluating', completedAgentIds: ['b', 'a'] })

    render(<BenchProgressStrip id="h1" />)

    expect(screen.getByText('Choosing the question')).toBeInTheDocument()
    expect(screen.getByText(/picking which question to ask/)).toBeInTheDocument()
    expect(screen.getByText('Precedent').closest('li')).toHaveAttribute(
      'data-completion-order',
      '1',
    )
    expect(screen.getByText('Clarification').closest('li')).toHaveAttribute(
      'data-completion-order',
      '2',
    )
  })

  it('keeps the chosen judge highlighted after the question is spoken', () => {
    seedSession({
      kind: 'chosen',
      completedAgentIds: ['a', 'b'],
      chosenAgentId: 'b',
    })

    render(<BenchProgressStrip id="h1" />)

    expect(screen.getByText('Question chosen')).toBeInTheDocument()
    expect(screen.getByText('Precedent').closest('li')).toHaveAttribute('data-state', 'chosen')
    expect(screen.getByText('Clarification').closest('li')).toHaveAttribute(
      'data-state',
      'completed',
    )
    expect(screen.queryByText(/picking which question to ask/)).toBeNull()
  })
})
