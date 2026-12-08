import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TranscriberPicker } from './TranscriberPicker'

describe('TranscriberPicker', () => {
  it('shows nothing when the server cannot offer ElevenLabs', () => {
    const { container } = render(
      <TranscriberPicker elevenlabsAvailable={false} value={null} onChange={vi.fn()} />,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('starts on the standard transcriber: ElevenLabs is something the student opts in to', () => {
    render(<TranscriberPicker elevenlabsAvailable value={null} onChange={vi.fn()} />)

    expect(screen.getByRole('group', { name: 'Transcribing your argument' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Standard transcription/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /ElevenLabs Scribe/ })).not.toBeChecked()
  })

  it('says that choosing ElevenLabs sends the microphone audio there', () => {
    render(<TranscriberPicker elevenlabsAvailable value={null} onChange={vi.fn()} />)

    expect(screen.getByText(/your microphone audio is sent to ElevenLabs/i)).toBeVisible()
    expect(screen.getByText(/the standard transcription takes over/i)).toBeVisible()
  })

  it('reports ElevenLabs when chosen, and null on the way back to standard', async () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <TranscriberPicker elevenlabsAvailable value={null} onChange={onChange} />,
    )

    await userEvent.click(screen.getByRole('radio', { name: /ElevenLabs Scribe/ }))
    expect(onChange).toHaveBeenLastCalledWith('elevenlabs')

    rerender(<TranscriberPicker elevenlabsAvailable value="elevenlabs" onChange={onChange} />)
    expect(screen.getByRole('radio', { name: /ElevenLabs Scribe/ })).toBeChecked()

    await userEvent.click(screen.getByRole('radio', { name: /Standard transcription/ }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})
