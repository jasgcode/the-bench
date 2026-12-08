import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_INTERRUPTION_DELAY_SEC } from '../sessionLength'
import { HearingConfigPanel } from './HearingConfigPanel'

describe('HearingConfigPanel', () => {
  it('marks the selected role and length for assistive tech', () => {
    render(<HearingConfigPanel defaultOpen sessionLength="10min" userRole="appellee" />)

    expect(screen.getByRole('radio', { name: '10 min' })).toBeChecked()
    expect(screen.getByRole('radio', { name: '5 min' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: /appellee/i })).toBeChecked()
    expect(screen.getByRole('radio', { name: /appellant/i })).not.toBeChecked()
  })

  it('lets an uncontrolled panel hold its own role and delay', () => {
    render(<HearingConfigPanel defaultOpen />)

    fireEvent.click(screen.getByRole('radio', { name: /appellee/i }))
    expect(screen.getByRole('radio', { name: /appellee/i })).toBeChecked()

    const delay = screen.getByLabelText(/interruption delay/i)
    fireEvent.change(delay, { target: { value: '45' } })
    expect(delay).toHaveValue(45)
  })

  it('starts counsel with a window to answer each question', () => {
    // Zero let the bench cut in on the first sentence of every answer.
    render(<HearingConfigPanel defaultOpen />)

    expect(DEFAULT_INTERRUPTION_DELAY_SEC).toBeGreaterThan(0)
    expect(screen.getByLabelText(/interruption delay/i)).toHaveValue(DEFAULT_INTERRUPTION_DELAY_SEC)
  })

  it('clamps the interruption delay on blur, not on every keystroke', () => {
    const onInterruptionDelaySecChange = vi.fn()
    render(
      <HearingConfigPanel
        defaultOpen
        onInterruptionDelaySecChange={onInterruptionDelaySecChange}
      />,
    )

    const delay = screen.getByLabelText(/interruption delay/i)
    fireEvent.change(delay, { target: { value: '900' } })
    expect(onInterruptionDelaySecChange).toHaveBeenLastCalledWith(900)

    fireEvent.blur(delay)
    expect(onInterruptionDelaySecChange).toHaveBeenLastCalledWith(300)
  })

  it('reports the selected session length', () => {
    const onSessionLengthChange = vi.fn()
    render(
      <HearingConfigPanel
        defaultOpen
        sessionLength="15min"
        onSessionLengthChange={onSessionLengthChange}
      />,
    )

    fireEvent.click(screen.getByRole('radio', { name: '5 min' }))

    expect(onSessionLengthChange).toHaveBeenCalledWith('5min')
  })

  it('offers Full Accuracy as an explicit whole-panel mode', () => {
    const onQuestioningModeChange = vi.fn()
    render(
      <HearingConfigPanel
        defaultOpen
        questioningMode="balanced"
        onQuestioningModeChange={onQuestioningModeChange}
      />,
    )

    expect(screen.getByText(/whole panel/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: /full accuracy questioning/i }))

    expect(onQuestioningModeChange).toHaveBeenCalledWith('full_accuracy')
  })

  it('offers bench deliberation as a checkbox only within full accuracy', () => {
    const onShowDeliberationChange = vi.fn()
    const { rerender } = render(
      <HearingConfigPanel
        defaultOpen
        questioningMode="balanced"
        showDeliberation={false}
        onShowDeliberationChange={onShowDeliberationChange}
      />,
    )

    expect(screen.queryByRole('checkbox', { name: /bench deliberation/i })).toBeNull()

    rerender(
      <HearingConfigPanel
        defaultOpen
        questioningMode="full_accuracy"
        showDeliberation={false}
        onShowDeliberationChange={onShowDeliberationChange}
      />,
    )

    fireEvent.click(screen.getByRole('checkbox', { name: /bench deliberation/i }))
    expect(onShowDeliberationChange).toHaveBeenCalledWith(true)
  })

  it('sets the uninterrupted opening independently of the session length', () => {
    // These were one number for a while, which silenced the bench for the whole
    // hearing. Picking a 5-minute session must not change the block.
    const onOpeningBlockSecChange = vi.fn()
    render(
      <HearingConfigPanel
        defaultOpen
        openingBlockSec={120}
        onOpeningBlockSecChange={onOpeningBlockSecChange}
      />,
    )

    expect(screen.getByLabelText(/uninterrupted opening/i)).toHaveValue(120)

    fireEvent.click(screen.getByRole('radio', { name: '5 min' }))

    expect(onOpeningBlockSecChange).not.toHaveBeenCalled()
  })

  it('hides the debug options unless the debug flag is on', () => {
    render(<HearingConfigPanel defaultOpen />)

    expect(screen.queryByLabelText(/interrupt immediately/i)).toBeNull()
  })

  it('zeroes both timers when the debug interrupt toggle is checked', () => {
    const onOpeningBlockSecChange = vi.fn()
    const onInterruptionDelaySecChange = vi.fn()
    render(
      <HearingConfigPanel
        defaultOpen
        showDebugOptions
        openingBlockSec={120}
        interruptionDelaySec={30}
        onOpeningBlockSecChange={onOpeningBlockSecChange}
        onInterruptionDelaySecChange={onInterruptionDelaySecChange}
      />,
    )

    fireEvent.click(screen.getByLabelText(/interrupt immediately/i))

    expect(onOpeningBlockSecChange).toHaveBeenCalledWith(0)
    expect(onInterruptionDelaySecChange).toHaveBeenCalledWith(0)
  })

  it('shows the debug toggle as checked when both timers are already zero', () => {
    // It is a shortcut for the two fields, not a mode of its own, so it must
    // agree with hand-entered zeroes rather than contradict them.
    render(
      <HearingConfigPanel
        defaultOpen
        showDebugOptions
        openingBlockSec={0}
        interruptionDelaySec={0}
      />,
    )

    expect(screen.getByLabelText(/interrupt immediately/i)).toBeChecked()
  })

  it('restores the previous timers when the debug toggle is unchecked', () => {
    render(<HearingConfigPanel defaultOpen showDebugOptions />)

    const toggle = screen.getByLabelText(/interrupt immediately/i)
    const opening = screen.getByLabelText(/uninterrupted opening/i)
    const delay = screen.getByLabelText(/interruption delay/i)
    fireEvent.change(opening, { target: { value: '90' } })

    fireEvent.click(toggle)
    expect(opening).toHaveValue(0)
    expect(delay).toHaveValue(0)

    fireEvent.click(toggle)
    expect(opening).toHaveValue(90)
    expect(delay).toHaveValue(DEFAULT_INTERRUPTION_DELAY_SEC)
  })

  it('reports the kernel backend toggle without debug options', () => {
    const onKernelBackendChange = vi.fn()
    render(
      <HearingConfigPanel
        defaultOpen
        kernelBackend={false}
        onKernelBackendChange={onKernelBackendChange}
      />,
    )

    const toggle = screen.getByLabelText(/experimental path/i)
    expect(toggle).not.toBeChecked()

    fireEvent.click(toggle)
    expect(onKernelBackendChange).toHaveBeenCalledWith(true)
  })

  it('shows the kernel backend toggle as checked when the hearing opts in', () => {
    render(<HearingConfigPanel defaultOpen kernelBackend />)

    expect(screen.getByLabelText(/experimental path/i)).toBeChecked()
  })
})
