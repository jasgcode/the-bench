import { useEffect, useState } from 'react'
import { formatTimerSeconds } from '../sessionLength'
import type { CourtMode, UserRole } from '../types'

export type AppellantTimerPhase = 'hidden' | 'pending' | 'active' | 'complete' | 'skipped'

export interface AppellantTimerState {
  phase: AppellantTimerPhase
  totalSeconds: number
  remainingSeconds: number
  elapsedSeconds: number
  progress: number
  label: string
  detail: string
  formattedRemaining: string
  formattedTotal: string
  /** Coarse announcement for assistive tech: changes at most once a minute. */
  announcement: string
}

interface UseAppellantTimerInput {
  courtMode: CourtMode
  userRole: UserRole
  /**
   * The uninterrupted opening, in seconds — the thing this timer counts down.
   *
   * It used to count the session length, which was a different quantity
   * wearing the same number: how long counsel had to argue, not how long the
   * bench stayed silent. They are set separately now, and this clock answers
   * only the second question.
   */
  openingBlockSec: number
  /** Set once when the opening block starts. Must NOT be cleared when the
   *  recorder stops: the backend stamps the block once and measures it against
   *  a monotonic clock, so pausing does not buy counsel more time. */
  openingStartedAt: number | null
}

export function useAppellantTimer({
  courtMode,
  userRole,
  openingBlockSec,
  openingStartedAt,
}: UseAppellantTimerInput): AppellantTimerState {
  const totalSeconds = Math.max(0, Math.round(openingBlockSec))
  const [now, setNow] = useState(() => Date.now())
  const running =
    courtMode === 'appellate_oral' && userRole === 'appellant' && openingStartedAt !== null

  useEffect(() => {
    if (!running) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [running])

  if (courtMode !== 'appellate_oral') {
    return hiddenTimer(totalSeconds)
  }

  if (userRole === 'appellee') {
    return {
      phase: 'skipped',
      totalSeconds,
      remainingSeconds: 0,
      elapsedSeconds: 0,
      progress: 1,
      label: 'Rebuttal phase',
      detail:
        'The appellant opening is treated as complete. The bench may interrupt once you begin.',
      formattedRemaining: formatTimerSeconds(0),
      formattedTotal: formatTimerSeconds(totalSeconds),
      announcement: 'Rebuttal phase. The bench may interrupt at any time.',
    }
  }

  // No opening block at all. There is nothing to count down, but staying
  // silent about it would leave counsel wondering when the first question is
  // due when the answer is "as soon as you have said something arguable".
  if (totalSeconds === 0) {
    return {
      phase: 'skipped',
      totalSeconds,
      remainingSeconds: 0,
      elapsedSeconds: 0,
      progress: 1,
      label: 'Bench may interrupt',
      detail: 'No opening block. The bench may ask as soon as you have made an argument.',
      formattedRemaining: formatTimerSeconds(0),
      formattedTotal: formatTimerSeconds(0),
      announcement: 'No opening block. The bench may interrupt at any time.',
    }
  }

  if (openingStartedAt === null) {
    return {
      phase: 'pending',
      totalSeconds,
      remainingSeconds: totalSeconds,
      elapsedSeconds: 0,
      progress: 1,
      label: 'Bench holds questions',
      detail: `The countdown starts when you start listening. No judge speaks for the first ${formatTimerSeconds(totalSeconds)}.`,
      formattedRemaining: formatTimerSeconds(totalSeconds),
      formattedTotal: formatTimerSeconds(totalSeconds),
      announcement: `Not started. The bench will hold questions for ${formatTimerSeconds(totalSeconds)} once you begin.`,
    }
  }

  const elapsedSeconds = Math.min(totalSeconds, Math.floor((now - openingStartedAt) / 1000))
  const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds)
  const complete = remainingSeconds === 0

  return {
    phase: complete ? 'complete' : 'active',
    totalSeconds,
    remainingSeconds,
    elapsedSeconds,
    progress: totalSeconds > 0 ? remainingSeconds / totalSeconds : 0,
    label: complete ? 'Bench may interrupt' : 'Bench holds questions',
    detail: complete
      ? 'Your opening block has ended. The bench may now interrupt with questions.'
      : 'No judge will speak until this reaches zero.',
    formattedRemaining: formatTimerSeconds(remainingSeconds),
    formattedTotal: formatTimerSeconds(totalSeconds),
    announcement: announceRemaining(remainingSeconds),
  }
}

/** Round to a whole minute (or a 30/10 second warning) so a polite live region
 *  speaks a handful of times across the block instead of once a second. */
function announceRemaining(remainingSeconds: number): string {
  if (remainingSeconds === 0) return 'Opening complete. The bench may now interrupt.'
  if (remainingSeconds <= 10) return '10 seconds until the bench may interrupt.'
  if (remainingSeconds <= 30) return '30 seconds until the bench may interrupt.'
  const minutes = Math.ceil(remainingSeconds / 60)
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} until the bench may interrupt.`
}

function hiddenTimer(totalSeconds: number): AppellantTimerState {
  return {
    phase: 'hidden',
    totalSeconds,
    remainingSeconds: 0,
    elapsedSeconds: 0,
    progress: 0,
    label: '',
    detail: '',
    formattedRemaining: formatTimerSeconds(0),
    formattedTotal: formatTimerSeconds(totalSeconds),
    announcement: '',
  }
}
