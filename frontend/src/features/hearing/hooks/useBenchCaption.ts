import { useEffect, useRef, useState } from 'react'
import { getAudioPlaybackQueue } from '../../../lib/audio'
import { captionAt, captionCues, readingSeconds } from '../captions'

export interface JudgeLine {
  id: string
  text: string
}

interface PlayingClip {
  element: HTMLAudioElement
  text: string
  cues: string[]
}

interface SilentLine {
  cues: string[]
  startedAt: number
  seconds: number
}

/** How long a new judge turn waits for its clip before it is captioned unvoiced. */
const VOICE_GRACE_MS = 400

/**
 * The caption line to show over the judge right now, or ''.
 *
 * Timed against the playing bench clip: the TTS queue hands over the element
 * and the text it speaks, and the cue advances with `currentTime`. When the
 * bench has no voice (muted, or TTS degraded to text) a new judge turn is
 * captioned on its own for a reading-time window instead, which is when
 * captions matter most.
 */
export function useBenchCaption(enabled: boolean, latestJudgeLine: JudgeLine | null): string {
  const [clip, setClip] = useState<PlayingClip | null>(null)
  const [progress, setProgress] = useState(0)
  const [silent, setSilent] = useState<SilentLine | null>(null)
  const [now, setNow] = useState(() => Date.now())
  // Texts a clip has already spoken, so a voiced line is not shown twice.
  const voiced = useRef(new Set<string>())
  // The judge turn present at mount belongs to history, not to this moment.
  const initialLineId = useRef(latestJudgeLine?.id ?? null)

  useEffect(() => {
    if (!enabled) return undefined
    return getAudioPlaybackQueue().onClipChange((element, caption) => {
      if (!element || !caption) {
        setClip(null)
        return
      }
      voiced.current.add(normalize(caption))
      setSilent(null)
      setProgress(0)
      setClip({ element, text: caption, cues: captionCues(caption) })
    })
  }, [enabled])

  useEffect(() => {
    if (!clip) return undefined
    const { element, text } = clip
    const update = () => {
      const duration =
        Number.isFinite(element.duration) && element.duration > 0
          ? element.duration
          : readingSeconds(text)
      setProgress(element.currentTime / duration)
    }
    element.addEventListener('timeupdate', update)
    return () => element.removeEventListener('timeupdate', update)
  }, [clip])

  const lineId = latestJudgeLine?.id ?? null
  const lineText = latestJudgeLine?.text ?? ''
  useEffect(() => {
    if (!enabled || !lineId || lineId === initialLineId.current) return undefined
    const timer = window.setTimeout(() => {
      if (voiced.current.has(normalize(lineText))) return
      // Something else is speaking; captioning this over it would put the
      // wrong words under a moving mouth.
      if (getAudioPlaybackQueue().isPlaying()) return
      setSilent({
        cues: captionCues(lineText),
        startedAt: Date.now(),
        seconds: readingSeconds(lineText),
      })
    }, VOICE_GRACE_MS)
    return () => window.clearTimeout(timer)
  }, [enabled, lineId, lineText])

  useEffect(() => {
    if (!silent) return undefined
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current - silent.startedAt >= silent.seconds * 1000) setSilent(null)
    }, 250)
    return () => window.clearInterval(timer)
  }, [silent])

  if (!enabled) return ''
  if (clip) return captionAt(clip.cues, progress)
  if (silent) return captionAt(silent.cues, (now - silent.startedAt) / (silent.seconds * 1000))
  return ''
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}
