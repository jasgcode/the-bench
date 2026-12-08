import { useEffect, useState } from 'react'

/**
 * Seconds left in counsel's argument, or null before it has started.
 *
 * Counts the session length chosen at setup from the moment counsel first
 * starts listening, the same stamp the opening-block timer uses. Not cleared
 * on stop, for the same reason: pausing the recorder does not stop the clock
 * a real court would keep.
 */
export function useArgumentClock(totalSeconds: number, startedAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (startedAt === null) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])

  if (startedAt === null) return null
  const elapsed = Math.floor((Math.max(now, startedAt) - startedAt) / 1000)
  return Math.max(0, totalSeconds - elapsed)
}
