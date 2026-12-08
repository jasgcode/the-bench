import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TranscriptView } from './TranscriptView'

const baseProps = {
  turns: [],
  liveMessage: 'Connected to the bench',
  interimTranscript: '',
  recording: false,
  canRecord: true,
  onStartRecording: vi.fn(),
  onStopRecording: vi.fn(),
}

describe('TranscriptView', () => {
  it('guides a ready user into the first exchange', () => {
    const onStartRecording = vi.fn()
    render(<TranscriptView {...baseProps} liveStatus="ready" onStartRecording={onStartRecording} />)

    expect(screen.getByText('Ready for the first exchange')).toBeInTheDocument()
    expect(screen.getByText(/select start listening when you are ready/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /start listening/i }))
    expect(onStartRecording).toHaveBeenCalledOnce()
  })

  it('shows an actionable error state without presenting it as live', () => {
    render(
      <TranscriptView
        {...baseProps}
        liveStatus="error"
        liveMessage="Microphone access was denied"
        canRecord={false}
      />,
    )

    expect(screen.getByText('Needs attention')).toBeInTheDocument()
    expect(screen.getByText('The live session needs attention')).toBeInTheDocument()
    // The footer stands down rather than restating the header chip or
    // truncating a second copy of the reason.
    expect(screen.queryByText('Session status')).not.toBeInTheDocument()
    // The panel states the actual reason. It used to restate "needs attention"
    // a third time and tell the reader to go look somewhere else for the cause.
    // Once, in the panel. The footer falls back to the short status label
    // rather than printing a truncated second copy of the same sentence.
    expect(screen.getAllByText('Microphone access was denied')).toHaveLength(1)
    expect(screen.queryByText(/check the message below/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /start listening/i })).toBeDisabled()
  })

  it('does not promise automatic recovery while disconnected', () => {
    render(
      <TranscriptView
        {...baseProps}
        liveStatus="disconnected"
        liveMessage="The live hearing connection closed"
        canRecord={false}
      />,
    )

    expect(screen.getByText('The live session is offline')).toBeInTheDocument()
    expect(screen.getAllByText('The live hearing connection closed')).toHaveLength(1)
    expect(screen.queryByText(/connect automatically/i)).not.toBeInTheDocument()
  })

  it('labels the active microphone state and stops listening on request', () => {
    const onStopRecording = vi.fn()
    render(
      <TranscriptView
        {...baseProps}
        liveStatus="recording"
        recording
        onStopRecording={onStopRecording}
      />,
    )

    expect(screen.getByText('The court is listening')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /stop listening/i }))
    expect(onStopRecording).toHaveBeenCalledOnce()
  })
})
