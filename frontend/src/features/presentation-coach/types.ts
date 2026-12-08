// Everything in this file is derived numbers. Nothing here may ever hold a
// frame, a pixel buffer, or a landmark mesh: these shapes are the only thing
// the analysis worker hands back, and the boundary is what keeps video local.

/** Who held the floor at a moment of the hearing, as seen by the browser. */
export type FloorState = 'bench' | 'counsel' | 'idle'

/** A floor change, in milliseconds since the recording started. */
export interface FloorEvent {
  t: number
  state: FloorState
}

export interface Point2 {
  x: number
  y: number
}

/** One analysed frame, reduced to a handful of numbers. */
export interface FrameSample {
  /** Milliseconds since the recording started. */
  t: number
  face: boolean
  /** Head rotation in degrees. Zero is facing the camera; the sign is not relied on. */
  yaw: number
  pitch: number
  /** Eye direction from blendshapes, roughly -1..1 each. Zero is centred. */
  eyeH: number
  eyeV: number
  /** Nose position in normalised image coordinates, for framing. */
  nose: Point2 | null
  /** Wrists, normalised image coordinates, null when not confidently visible. */
  wristL: Point2 | null
  wristR: Point2 | null
  /** Shoulder line, null when either shoulder is not visible. */
  shoulderWidth: number | null
  shoulderTiltDeg: number | null
}

export type MomentKind = 'steady-eye-contact' | 'looked-away' | 'out-of-frame' | 'nod' | 'shake'

export interface Moment {
  t: number
  /** Length of the moment in ms; 0 for an instant. */
  durationMs: number
  kind: MomentKind
  floor: FloorState
  label: string
  tone: 'positive' | 'neutral' | 'improve'
}

/** Share of time, 0..1, or null when there was too little to judge. */
export type Share = number | null

export interface PresentationMetrics {
  /** Recording length, ms. */
  durationMs: number
  /** Time covered by analysed frames, ms. */
  analyzedMs: number
  speakingMs: number
  listeningMs: number
  faceVisible: Share
  camera: {
    overall: Share
    whileSpeaking: Share
    whileListening: Share
  }
  nods: { total: number; whileListening: number }
  shakes: { total: number; whileListening: number }
  gestures: {
    handsVisible: Share
    /** Share of speaking time with visible hand movement. */
    activeWhileSpeaking: Share
    /** Distinct gesture bursts per minute of speaking. */
    burstsPerMinute: number | null
  }
  posture: {
    shouldersLevel: Share
    centered: Share
  }
  moments: Moment[]
}
