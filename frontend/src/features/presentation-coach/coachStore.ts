import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { FloorEvent, FrameSample } from './types'

/** A finished recording and what was measured from it. Lives in this tab only. */
export interface CoachResult {
  /** Object URL of the recorded Blob. Revoked on discard. */
  url: string
  mimeType: string
  sizeBytes: number
  durationMs: number
  samples: FrameSample[]
  floor: FloorEvent[]
  /** Whether on-device analysis ran for the whole recording, part of it, or not at all. */
  analysis: 'complete' | 'partial' | 'unavailable'
  /** Why the recording stopped on its own, when it did. */
  stoppedReason: 'limit' | null
}

interface CoachState {
  /** Per-hearing opt-in. The only thing persisted, and it is a boolean. */
  optedIn: Record<string, boolean>
  /**
   * Recordings, in memory only. Video is never written to storage the app
   * syncs, and refreshing the tab drops it; downloading is the student's call.
   */
  results: Record<string, CoachResult>
  setOptedIn: (hearingId: string, value: boolean) => void
  saveResult: (hearingId: string, result: CoachResult) => void
  discardResult: (hearingId: string) => void
}

export const useCoachStore = create<CoachState>()(
  persist(
    (set, get) => ({
      optedIn: {},
      results: {},
      setOptedIn: (hearingId, value) =>
        set((state) => {
          const optedIn = { ...state.optedIn }
          if (value) optedIn[hearingId] = true
          else delete optedIn[hearingId]
          return { optedIn }
        }),
      saveResult: (hearingId, result) => {
        const previous = get().results[hearingId]
        if (previous && previous.url !== result.url) URL.revokeObjectURL(previous.url)
        set((state) => ({ results: { ...state.results, [hearingId]: result } }))
      },
      discardResult: (hearingId) => {
        const previous = get().results[hearingId]
        if (previous) URL.revokeObjectURL(previous.url)
        set((state) => {
          const results = { ...state.results }
          delete results[hearingId]
          return { results }
        })
      },
    }),
    {
      name: 'bench-presentation-coach',
      partialize: (state) => ({ optedIn: state.optedIn }),
    },
  ),
)
