import { getAudioPlaybackQueue } from '../lib/audio'
import { restoredPipeline } from '../features/hearing/pipeline'
import {
  useHearingSessionStore,
  type HearingSession,
} from '../features/hearing/hooks/useHearingSession'
import { useHistoryStore } from '../stores/historyStore'

declare global {
  interface Window {
    __benchTest?: {
      runAudioOverlapTest: () => Promise<{ maxConcurrent: number; playCount: number }>
      /** `overrides` lets a spec seed a hearing that has already been argued. */
      seedActiveHearing: (id: string, overrides?: Partial<HearingSession>) => void
    }
  }
}

export function installBenchTestApi() {
  window.__benchTest = {
    async runAudioOverlapTest() {
      let concurrent = 0
      let maxConcurrent = 0
      let playCount = 0

      class MockAudio {
        volume = 1
        onended: ((this: HTMLAudioElement, _ev: Event) => void) | null = null
        pause = () => {}

        play() {
          playCount += 1
          concurrent += 1
          maxConcurrent = Math.max(maxConcurrent, concurrent)
          window.setTimeout(() => {
            concurrent -= 1
            const handler = this.onended
            if (handler) handler.call(this as unknown as HTMLAudioElement, new Event('ended'))
          }, 15)
          return Promise.resolve()
        }
      }

      const originalAudio = window.Audio
      window.Audio = MockAudio as typeof Audio

      try {
        const queue = getAudioPlaybackQueue()
        queue.enqueue({ url: 'blob:first' })
        queue.enqueue({ url: 'blob:second' })
        queue.enqueue({ url: 'blob:third' })

        await new Promise<void>((resolve) => {
          const started = Date.now()
          const wait = () => {
            if (playCount >= 3 && concurrent === 0) {
              resolve()
              return
            }
            if (Date.now() - started > 2_000) {
              resolve()
              return
            }
            window.setTimeout(wait, 10)
          }
          wait()
        })
      } finally {
        window.Audio = originalAudio
      }

      return { maxConcurrent, playCount }
    },
    seedActiveHearing(id: string, overrides: Partial<HearingSession> = {}) {
      const title = overrides.title ?? 'E2E active hearing'
      useHistoryStore.setState((state) => ({
        hydrationStatus: 'ready',
        byMode: {
          ...state.byMode,
          hearing: [
            {
              id,
              title,
              bucket: 'today',
              pinned: false,
              started: true,
            },
            ...state.byMode.hearing.filter((entry) => entry.id !== id),
          ],
        },
      }))

      useHearingSessionStore.getState().setSession(id, {
        judgeNote: 'A skeptical bench.',
        panelAgents: [],
        status: 'ready',
        statusMessage: 'Hearing session ready',
        plaintiff: null,
        defense: null,
        agenda: [],
        transcript: [],
        scores: [],
        caseSummary: 'Summary',
        legalIssues: [],
        azureServices: null,
        sessionLength: '1min',
        questioningMode: 'full_accuracy',
        showDeliberation: false,
        courtMode: 'appellate_oral',
        userRole: 'appellant',
        interruptionDelaySec: 0,
        openingBlockSec: 120,
        kernelBackend: false,
        judgeFace: 'judge-1',
        speechTerms: [],
        predictedTopicSets: {
          case_summary: 'Summary',
          key_legal_issues: [],
          predictions: [],
        },
        pipeline: restoredPipeline(),
        includeBriefAnalysis: false,
        ...overrides,
        // Last, so an override cannot point the session at another hearing.
        id,
        title,
      })
    },
  }
}
