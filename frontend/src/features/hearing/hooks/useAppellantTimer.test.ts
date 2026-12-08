import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppellantTimer } from './useAppellantTimer'

describe('useAppellantTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('counts down during an appellant opening block', () => {
    const { result, rerender } = renderHook(
      (props: { openingStartedAt: number | null }) =>
        useAppellantTimer({
          courtMode: 'appellate_oral',
          userRole: 'appellant',
          openingBlockSec: 60,
          openingStartedAt: props.openingStartedAt,
        }),
      { initialProps: { openingStartedAt: null as number | null } },
    )

    expect(result.current.phase).toBe('pending')
    expect(result.current.remainingSeconds).toBe(60)

    rerender({ openingStartedAt: Date.now() })
    expect(result.current.phase).toBe('active')

    act(() => {
      vi.advanceTimersByTime(15_000)
    })

    expect(result.current.remainingSeconds).toBe(45)
    expect(result.current.formattedRemaining).toBe('0:45')
  })

  it('keeps running while the recorder is stopped', () => {
    const startedAt = Date.now()
    const { result } = renderHook(() =>
      useAppellantTimer({
        courtMode: 'appellate_oral',
        userRole: 'appellant',
        openingBlockSec: 60,
        openingStartedAt: startedAt,
      }),
    )

    act(() => {
      vi.advanceTimersByTime(30_000)
    })

    // The block is wall-clock on the backend, so pausing must not buy time back.
    expect(result.current.remainingSeconds).toBe(30)
  })

  it('announces coarsely so a live region does not read every tick', () => {
    const { result, rerender } = renderHook(
      (props: { openingStartedAt: number | null }) =>
        useAppellantTimer({
          courtMode: 'appellate_oral',
          userRole: 'appellant',
          openingBlockSec: 300,
          openingStartedAt: props.openingStartedAt,
        }),
      { initialProps: { openingStartedAt: Date.now() as number | null } },
    )

    const first = result.current.announcement
    expect(first).toBe('5 minutes until the bench may interrupt.')

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(result.current.announcement).toBe(first)

    act(() => {
      vi.advanceTimersByTime(290_000)
    })
    expect(result.current.announcement).toBe('10 seconds until the bench may interrupt.')

    rerender({ openingStartedAt: null })
    expect(result.current.phase).toBe('pending')
  })

  it('says the bench is already open when there is no opening block', () => {
    // The debug "interrupt immediately" toggle sends zero. A countdown of zero
    // would read as a stuck clock, so the card says what is true instead.
    const { result } = renderHook(() =>
      useAppellantTimer({
        courtMode: 'appellate_oral',
        userRole: 'appellant',
        openingBlockSec: 0,
        openingStartedAt: Date.now(),
      }),
    )

    expect(result.current.phase).toBe('skipped')
    expect(result.current.label).toBe('Bench may interrupt')
    expect(result.current.announcement).toBe(
      'No opening block. The bench may interrupt at any time.',
    )
  })

  it('counts the opening block rather than the length of the hearing', () => {
    // These were the same number only because the block was derived from the
    // session length; a 2-minute block in a 15-minute hearing counts to 2.
    const { result } = renderHook(() =>
      useAppellantTimer({
        courtMode: 'appellate_oral',
        userRole: 'appellant',
        openingBlockSec: 120,
        openingStartedAt: Date.now(),
      }),
    )

    expect(result.current.totalSeconds).toBe(120)
    expect(result.current.formattedRemaining).toBe('2:00')
  })

  it('marks the opening skipped for appellee role', () => {
    const { result } = renderHook(() =>
      useAppellantTimer({
        courtMode: 'appellate_oral',
        userRole: 'appellee',
        openingBlockSec: 900,
        openingStartedAt: Date.now(),
      }),
    )

    expect(result.current.phase).toBe('skipped')
    expect(result.current.label).toBe('Rebuttal phase')
  })
})
