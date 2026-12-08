import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { evaluationFrame } from '../data/evaluationFixture'
import { parseHearingEvaluation } from '../evaluation'
import { HearingEvaluationPanel } from './HearingEvaluationPanel'

const evaluation = parseHearingEvaluation(evaluationFrame)

describe('HearingEvaluationPanel', () => {
  it('leads with the overall rating and the court guide it used', () => {
    render(<HearingEvaluationPanel evaluation={evaluation} state={{ kind: 'done' }} />)

    expect(screen.getByText('Developing', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByText('Average 2.00 of 3')).toBeInTheDocument()
    expect(screen.getByText('Draft guide')).toBeInTheDocument()
    expect(screen.getByText(/1 set aside because the evaluator gave no quote/)).toBeInTheDocument()
    expect(screen.getByText(/drafted by The Bench/)).toBeInTheDocument()
  })

  it('shows each row with its score, quote, and what the code changed', () => {
    render(<HearingEvaluationPanel evaluation={evaluation} state={{ kind: 'done' }} />)

    const flagged = screen.getByRole('listitem', { name: 'Row 4.1: Answer first' })
    expect(within(flagged).getByLabelText('Score 1')).toBeInTheDocument()
    expect(within(flagged).getByText('Red flag')).toBeInTheDocument()
    expect(within(flagged).getByText(/Marrow is really the key case/)).toBeInTheDocument()
    expect(within(flagged).getByText(/This row scores 1/)).toBeInTheDocument()

    const untested = screen.getByRole('listitem', { name: 'Row 4.3: Hypotheticals' })
    expect(within(untested).getByText('N/A')).toBeInTheDocument()
    expect(within(untested).getByText('Not tested')).toBeInTheDocument()

    const setAside = screen.getByRole('listitem', { name: 'Row 4.6: Returning to the point' })
    expect(within(setAside).getByText('Set aside')).toBeInTheDocument()

    const delivery = screen.getByRole('listitem', { name: 'Row 5.2: Conversational pace' })
    expect(within(delivery).getByText(/about 186 words a minute \(fast\)/)).toBeInTheDocument()

    const answering = screen.getByRole('region', { name: 'Section 4: Answering the bench' })
    expect(within(answering).getByText('Section average 2.00')).toBeInTheDocument()
  })

  it('offers a retry after a failed evaluation', async () => {
    const onRetry = vi.fn()
    render(
      <HearingEvaluationPanel
        evaluation={undefined}
        state={{ kind: 'error', message: 'The evaluation could not be completed. Try again.' }}
        onRetry={onRetry}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('does not offer a retry when there was too little to score', () => {
    render(
      <HearingEvaluationPanel
        evaluation={undefined}
        state={{ kind: 'insufficient', message: 'Counsel spoke 12 words.' }}
        onRetry={vi.fn()}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Counsel spoke 12 words.')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})
