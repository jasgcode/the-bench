import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { RetryHearingButton } from './RetryHearingButton'

const AVAILABLE = { kind: 'available' } as const

describe('RetryHearingButton', () => {
  it('retries an ended hearing at once, since the attempt is kept', async () => {
    const onRetry = vi.fn()
    render(<RetryHearingButton variant="retry" availability={AVAILABLE} onRetry={onRetry} />)

    expect(screen.getByText(/this attempt stays in your history/i)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry this hearing' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('asks before starting over mid-hearing, and says the attempt will not be scored', async () => {
    const onRetry = vi.fn()
    render(<RetryHearingButton variant="restart" availability={AVAILABLE} onRetry={onRetry} />)

    await userEvent.click(screen.getByRole('button', { name: 'Start over' }))

    expect(onRetry).not.toHaveBeenCalled()
    expect(screen.getByText(/it will not be scored/i)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Start over from the beginning' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('goes back to the hearing when the student cancels', async () => {
    const onRetry = vi.fn()
    render(<RetryHearingButton variant="restart" availability={AVAILABLE} onRetry={onRetry} />)

    await userEvent.click(screen.getByRole('button', { name: 'Start over' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onRetry).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Start over' })).toBeInTheDocument()
  })

  it('explains why a hearing saved without its briefs cannot be retried', () => {
    render(
      <RetryHearingButton
        variant="retry"
        availability={{ kind: 'unavailable', reason: 'The briefs are no longer on file.' }}
        onRetry={vi.fn()}
      />,
    )

    const button = screen.getByRole('button', { name: 'Retry this hearing' })
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription('The briefs are no longer on file.')
  })

  it('waits for the evaluation, which leaving the page would lose', () => {
    render(
      <RetryHearingButton variant="retry" availability={AVAILABLE} scoring onRetry={vi.fn()} />,
    )

    expect(screen.getByRole('button', { name: 'Retry this hearing' })).toBeDisabled()
    expect(screen.getByText(/once the evaluation has finished/i)).toBeInTheDocument()
  })
})
