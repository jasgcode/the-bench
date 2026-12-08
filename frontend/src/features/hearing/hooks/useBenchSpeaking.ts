import { useEffect, useState } from 'react'
import { getAudioPlaybackQueue } from '../../../lib/audio'

/**
 * True while a bench clip is playing through the shared TTS queue. Drives the
 * judge avatar's lip sync; the avatar's own analyser reads the loudness.
 */
export function useBenchSpeaking(): boolean {
  const [speaking, setSpeaking] = useState(false)
  useEffect(
    () => getAudioPlaybackQueue().onClipChange((element) => setSpeaking(element !== null)),
    [],
  )
  return speaking
}
