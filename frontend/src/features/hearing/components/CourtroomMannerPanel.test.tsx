import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { DecorumReport } from '../decorum'
import { CourtroomMannerPanel } from './CourtroomMannerPanel'

const REPORT: DecorumReport = {
  counselTurns: 5,
  questionsAnswered: 2,
  honorificUses: 3,
  items: [
    {
      id: 'opening',
      title: 'Opening address',
      guidance: 'Begin with "May it please the court."',
      status: 'met',
      count: 0,
      detail: '',
      notes: [],
    },
    {
      id: 'assent',
      title: 'Answering yes or no',
      guidance: 'Say "Yes, Your Honor."',
      status: 'needs_work',
      count: 2,
      detail: '',
      notes: ['Answered “Yeah”.'],
    },
    {
      id: 'closing',
      title: 'Closing',
      guidance: 'State the relief you ask for.',
      status: 'not_observed',
      count: 0,
      detail: '',
      notes: [],
    },
  ],
}

describe('CourtroomMannerPanel', () => {
  it('renders nothing before the checker has reported', () => {
    const { container } = render(<CourtroomMannerPanel report={undefined} live={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('stays folded to one line while counsel is speaking', () => {
    render(<CourtroomMannerPanel report={REPORT} live />)
    expect(screen.getByText('1 thing to work on')).toBeInTheDocument()
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument()
    expect(screen.queryByText('Answering yes or no')).not.toBeInTheDocument()
  })

  it('opens into the full review when not recording', () => {
    render(<CourtroomMannerPanel report={REPORT} live={false} />)
    expect(screen.getByText('Opening address')).toBeInTheDocument()
    expect(screen.getByText('Done well')).toBeInTheDocument()
    expect(screen.getByText('Not heard')).toBeInTheDocument()
    expect(screen.getByText('“Your Honor” ×3')).toBeInTheDocument()
  })

  it('shows advice and examples only for items that need work', () => {
    render(<CourtroomMannerPanel report={REPORT} live={false} />)
    expect(screen.getByText('Say "Yes, Your Honor."')).toBeInTheDocument()
    expect(screen.getByText('Answered “Yeah”.')).toBeInTheDocument()
    expect(screen.getByText('2 times')).toBeInTheDocument()
    expect(screen.queryByText('Begin with "May it please the court."')).not.toBeInTheDocument()
  })

  it('lets the student open it mid-hearing', () => {
    render(<CourtroomMannerPanel report={REPORT} live />)
    fireEvent.click(screen.getByRole('button', { name: /courtroom manner/i }))
    expect(screen.getByText('Answering yes or no')).toBeInTheDocument()
  })
})
