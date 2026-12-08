import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BenchVoicePicker } from './BenchVoicePicker'

const VOICES = [
  { id: 'measured', name: 'Measured', description: 'Low and unhurried.' },
  { id: 'brisk', name: 'Brisk', description: 'Quick and dry.' },
]

describe('BenchVoicePicker', () => {
  it('shows nothing when the server offers no other voice', () => {
    const { container } = render(<BenchVoicePicker voices={[]} value={null} onChange={vi.fn()} />)

    expect(container).toBeEmptyDOMElement()
  })

  it('starts on the standard voice: another voice is something the student opts in to', () => {
    render(<BenchVoicePicker voices={VOICES} value={null} onChange={vi.fn()} />)

    // Named, so a screen reader announces what the choices are for.
    expect(screen.getByRole('group', { name: 'The bench’s voice' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Standard voice/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Measured/ })).not.toBeChecked()
  })

  it('says who reads the other voices and what is sent there', () => {
    render(<BenchVoicePicker voices={VOICES} value={null} onChange={vi.fn()} />)

    expect(screen.getByText(/the words the bench speaks are sent to ElevenLabs/i)).toBeVisible()
    expect(screen.getByText(/carries on in the standard voice/i)).toBeVisible()
  })

  it('reports the chosen voice, and null when the student goes back to standard', async () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <BenchVoicePicker voices={VOICES} value={null} onChange={onChange} />,
    )

    await userEvent.click(screen.getByRole('radio', { name: /Brisk/ }))
    expect(onChange).toHaveBeenLastCalledWith('brisk')

    rerender(<BenchVoicePicker voices={VOICES} value="brisk" onChange={onChange} />)
    expect(screen.getByRole('radio', { name: /Brisk/ })).toBeChecked()
    await userEvent.click(screen.getByRole('radio', { name: /Standard voice/ }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('shows the standard voice for a saved choice the server no longer offers', () => {
    render(<BenchVoicePicker voices={VOICES} value="retired_voice" onChange={vi.fn()} />)

    expect(screen.getByRole('radio', { name: /Standard voice/ })).toBeChecked()
  })
})
