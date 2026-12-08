import type { HearingLiveStatus } from './hooks/useHearingLiveLoop'
import { formatTimerSeconds } from './sessionLength'

/**
 * The lectern light over the judge.
 *
 * Real appellate courts put a green / amber / red light on the lectern so
 * counsel never has to look away from the bench to know where they stand.
 * This is the same idea, plus the two states a live simulation adds: the bench
 * is asking, and the bench is conferring before it asks.
 */
export type StageCueTone = 'floor' | 'bench' | 'conferring' | 'low' | 'expired' | 'idle' | 'offline'

export interface StageCue {
  tone: StageCueTone
  label: string
  /** Time left in the argument, when a clock is running. */
  time: string | null
}

export interface StageCueInput {
  liveStatus: HearingLiveStatus
  /** The hearing is still being built (agenda, panel), so no socket yet. */
  preparing: boolean
  /** A bench clip is playing through the TTS queue. */
  benchSpeaking: boolean
  /** The panel is evaluating a question (full accuracy only). */
  deliberating: boolean
  /** Argument time left, or null before counsel has started. */
  remainingSeconds: number | null
  /** The whole argument, so "low" can scale with the hearing. */
  totalSeconds: number
}

/**
 * Amber at a fifth of the argument, but never later than one minute out and
 * never earlier than five: a 5-minute drill and a 30-minute hearing both get a
 * warning counsel can act on.
 */
export function lowTimeThresholdSeconds(totalSeconds: number): number {
  return Math.min(300, Math.max(60, Math.round(totalSeconds * 0.2)))
}

export function stageCue({
  liveStatus,
  preparing,
  benchSpeaking,
  deliberating,
  remainingSeconds,
  totalSeconds,
}: StageCueInput): StageCue {
  const time = remainingSeconds === null ? null : formatTimerSeconds(Math.max(0, remainingSeconds))

  // Counsel ended the hearing: no clock, nothing more will be heard.
  if (liveStatus === 'ended') return { tone: 'offline', label: 'Hearing ended', time: null }
  // A dead socket outranks everything: no light should suggest the bench is
  // listening when nothing will reach it.
  if (liveStatus === 'error' || liveStatus === 'disconnected' || liveStatus === 'connecting') {
    const label =
      liveStatus === 'connecting'
        ? 'Connecting to the bench'
        : preparing && liveStatus === 'disconnected'
          ? 'Preparing the bench'
          : 'Live session offline'
    return { tone: 'offline', label, time }
  }
  // The judge talking is the one thing counsel must not talk over, so it wins
  // over the clock. Time running out does not stop a question being asked.
  if (benchSpeaking) return { tone: 'bench', label: 'The bench is asking', time }
  if (remainingSeconds !== null && remainingSeconds <= 0) {
    return { tone: 'expired', label: 'Time has expired', time }
  }
  if (deliberating) return { tone: 'conferring', label: 'The bench is conferring', time }
  if (liveStatus === 'recording') {
    if (remainingSeconds !== null && remainingSeconds <= lowTimeThresholdSeconds(totalSeconds)) {
      return { tone: 'low', label: 'Time running low', time }
    }
    return { tone: 'floor', label: 'You have the floor', time }
  }
  return {
    tone: 'idle',
    label: remainingSeconds === null ? 'Ready when you are' : 'Paused',
    time,
  }
}
