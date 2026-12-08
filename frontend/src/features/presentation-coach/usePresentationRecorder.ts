import { useEffect, useState, useSyncExternalStore } from 'react'
import { getAudioPlaybackQueue } from '../../lib/audio'
import { useCoachStore } from './coachStore'
import { PresentationRecorder } from './recorder'
import type { FloorState } from './types'

/**
 * One recorder per mounted coach panel. Unmounting finalizes a recording in
 * progress into the store, so leaving the hearing and coming back keeps it.
 */
export function usePresentationRecorder(hearingId: string, floor: FloorState) {
  const saveResult = useCoachStore((s) => s.saveResult)
  const [recorder] = useState(
    () => new PresentationRecorder({ onResult: (result) => saveResult(hearingId, result) }),
  )
  const snapshot = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot)

  useEffect(() => () => recorder.dispose(), [recorder])
  useEffect(() => recorder.setFloor(floor), [recorder, floor])

  return { recorder, snapshot }
}

/** True while a bench clip plays through the shared TTS queue. */
export function useBenchAudioPlaying(): boolean {
  const [playing, setPlaying] = useState(false)
  useEffect(
    () => getAudioPlaybackQueue().onClipChange((element) => setPlaying(element !== null)),
    [],
  )
  return playing
}
