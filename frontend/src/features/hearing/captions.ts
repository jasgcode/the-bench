/**
 * Caption timing for the judge's spoken questions.
 *
 * Broadcast captions show one or two lines at a time and advance with the
 * speech; a whole bench question pasted over the face at once is a paragraph,
 * not a caption. The audio gives us a progress fraction (currentTime over
 * duration) but no word timings, so cues are placed by character share: a cue
 * holding a third of the characters gets a third of the clip. Speech rate is
 * close enough to uniform across one question for that to track.
 */

/** About two lines at caption size on a phone. */
export const CAPTION_CUE_MAX_CHARS = 84

/** Same reading rate the backend's speech buffer assumes. */
const WORDS_PER_SECOND = 2.65
const MIN_READ_SECONDS = 2
const MAX_READ_SECONDS = 14

/**
 * A period that does not end a sentence. Case names are the obvious trap: the
 * bench says "Carson v. Harbor City" constantly, and splitting there strands
 * "v." at the end of one cue.
 */
const ABBREVIATION =
  /(?:^|\s)(?:v|vs|cf|id|no|nos|mr|mrs|ms|dr|inc|co|corp|ltd|st|art|sec|ch|cir|app|supp|e\.g|i\.e|u\.s|[a-z])\.$/i

/**
 * Split text into caption cues. Sentence ends always break; long sentences
 * break at the last comma-or-space that keeps a cue under *maxChars*.
 */
export function captionCues(text: string, maxChars = CAPTION_CUE_MAX_CHARS): string[] {
  const clean = stripEmphasis(text).replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const cues: string[] = []
  for (const raw of sentences(clean)) {
    let rest = raw.trim()
    while (rest.length > maxChars) {
      const window = rest.slice(0, maxChars + 1)
      const comma = window.lastIndexOf(', ')
      const space = window.lastIndexOf(' ')
      // Prefer a clause boundary if it is not absurdly early in the line.
      const cut = comma > maxChars * 0.45 ? comma + 1 : space > 0 ? space : maxChars
      cues.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    if (rest) cues.push(rest)
  }
  return cues
}

function sentences(text: string): string[] {
  const out: string[] = []
  for (const piece of text.split(/(?<=[.?!]["')\]]*)\s+/)) {
    const previous = out.at(-1)
    if (previous !== undefined && ABBREVIATION.test(previous)) {
      out[out.length - 1] = `${previous} ${piece}`
    } else {
      out.push(piece)
    }
  }
  return out
}

/** The model writes case names in markdown italics; a caption shows the words. */
function stripEmphasis(text: string): string {
  return text.replace(/(\*{1,3}|_{1,3})(\S(?:.*?\S)?)\1/g, '$2').replace(/\*/g, '')
}

/** The cue to show at *progress* (0..1) through the spoken clip. */
export function captionAt(cues: string[], progress: number): string {
  if (cues.length === 0) return ''
  const total = cues.reduce((sum, cue) => sum + cue.length, 0)
  const target = Math.min(0.9999, Math.max(0, progress)) * total
  let seen = 0
  for (const cue of cues) {
    seen += cue.length
    if (target < seen) return cue
  }
  return cues[cues.length - 1] ?? ''
}

/**
 * How long a caption stays up when there is no audio to time it against:
 * the bench's voice is muted or degraded to text.
 */
export function readingSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length
  return Math.min(MAX_READ_SECONDS, Math.max(MIN_READ_SECONDS, words / WORDS_PER_SECOND + 0.5))
}
