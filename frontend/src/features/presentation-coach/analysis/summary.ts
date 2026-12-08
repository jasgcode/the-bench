import type { PresentationMetrics } from '../types'

export interface CoachNote {
  id: string
  tone: 'positive' | 'neutral' | 'improve'
  text: string
}

const pct = (value: number) => `${Math.round(value * 100)}%`

/**
 * Plain-language notes from the metrics, written on the device.
 *
 * Deterministic on purpose: the numbers are heuristics from a webcam, and a
 * fixed sentence per band is easier to trust and to argue with than generated
 * prose. Each note says what was measured, not what the student is.
 */
export function summarizePresentation(m: PresentationMetrics): CoachNote[] {
  const notes: CoachNote[] = []

  if (m.analyzedMs < 15000) {
    notes.push({
      id: 'too-short',
      tone: 'neutral',
      text: 'There was not enough analysed video to say much. Record at least a minute of argument for useful feedback.',
    })
    return notes
  }

  // Without a floor timeline (the mic was never opened while recording)
  // there is no "while arguing" to speak of, so say what was measured.
  const split = m.camera.whileSpeaking !== null
  const camera = split ? m.camera.whileSpeaking : m.camera.overall
  const span = split ? 'of the time you were arguing' : 'of the recording'
  if (camera !== null) {
    if (camera >= 0.7) {
      notes.push({
        id: 'camera',
        tone: 'positive',
        text: `You faced the camera about ${pct(camera)} ${span}. On a remote bench that reads as steady eye contact.`,
      })
    } else if (camera >= 0.4) {
      notes.push({
        id: 'camera',
        tone: 'neutral',
        text: `You faced the camera about ${pct(camera)} ${span}. Try lifting your eyes to the camera when you state each point, then glance at notes between them.`,
      })
    } else {
      notes.push({
        id: 'camera',
        tone: 'improve',
        text: `You faced the camera about ${pct(camera)} ${span}. Judges notice when counsel reads. Put your outline beside the camera so a glance down is shorter.`,
      })
    }
  }
  if (!split && m.listeningMs < 20000) {
    notes.push({
      id: 'no-floor',
      tone: 'neutral',
      text: 'Your microphone was off for most of this recording, so these notes cover the whole video rather than separating your argument from the judges’ questions.',
    })
  }

  if (m.listeningMs >= 20000) {
    if (m.nods.whileListening > 0) {
      notes.push({
        id: 'nods',
        tone: 'positive',
        text: `You nodded ${m.nods.whileListening} ${m.nods.whileListening === 1 ? 'time' : 'times'} while the bench was speaking. A small nod tells a judge you are following the question.`,
      })
    } else {
      notes.push({
        id: 'nods',
        tone: 'neutral',
        text: 'You held still while the bench was speaking. A small nod shows you are tracking a question without conceding it.',
      })
    }
    if (m.shakes.whileListening >= 2) {
      notes.push({
        id: 'shakes',
        tone: 'improve',
        text: `You shook your head ${m.shakes.whileListening} times while a judge was speaking. Even when you disagree, let the question finish and answer it in words.`,
      })
    }
  }

  const { burstsPerMinute, handsVisible } = m.gestures
  if (handsVisible !== null && handsVisible < 0.15) {
    notes.push({
      id: 'gestures',
      tone: 'neutral',
      text: 'Your hands were rarely in frame, so gestures could not be measured. Sit back a little if you want them counted.',
    })
  } else if (burstsPerMinute !== null) {
    if (burstsPerMinute < 1) {
      notes.push({
        id: 'gestures',
        tone: 'neutral',
        text: 'Your hands stayed mostly still while you argued. An occasional open-hand gesture on a key point can add emphasis.',
      })
    } else if (burstsPerMinute > 12) {
      notes.push({
        id: 'gestures',
        tone: 'improve',
        text: `About ${Math.round(burstsPerMinute)} gestures a minute while you argued. That much movement can distract; save gestures for the points you want remembered.`,
      })
    } else {
      notes.push({
        id: 'gestures',
        tone: 'positive',
        text: `About ${Math.round(burstsPerMinute)} gestures a minute while you argued, which is a measured pace.`,
      })
    }
  }

  if (m.faceVisible !== null && m.faceVisible < 0.85) {
    notes.push({
      id: 'framing',
      tone: 'improve',
      text: `Your face was in frame ${pct(m.faceVisible)} of the time. Check the camera angle before the next hearing.`,
    })
  } else if (m.posture.centered !== null && m.posture.centered < 0.7) {
    notes.push({
      id: 'framing',
      tone: 'neutral',
      text: 'You sat off to one side of the frame for much of the hearing. Centre yourself so the bench sees you square on.',
    })
  }

  if (m.posture.shouldersLevel !== null && m.posture.shouldersLevel < 0.6) {
    notes.push({
      id: 'posture',
      tone: 'neutral',
      text: 'Your shoulders were tilted for a good part of the hearing. Sitting square reads as composed.',
    })
  }

  return notes
}
