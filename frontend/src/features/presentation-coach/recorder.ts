import type { WorkerRequest, WorkerResponse } from './analysis/protocol'
import type { CoachResult } from './coachStore'
import type { FloorEvent, FloorState, FrameSample } from './types'

/**
 * Camera capture, recording, and frame sampling for one hearing.
 *
 * Privacy boundary: the MediaStream, the recorded chunks, and every frame stay
 * inside this object, the analysis worker it owns, and the Blob it hands to
 * the store. Nothing here imports the API client, and nothing here should.
 */

/** Bounds on what one recording may hold in memory. */
export const RECORDING_LIMITS = {
  maxDurationMs: 60 * 60 * 1000,
  maxBytes: 450 * 1024 * 1024,
  videoBitsPerSecond: 700_000,
  audioBitsPerSecond: 64_000,
} as const

/** Sampling cadence. The analyser adapts between these. */
const SAMPLING = {
  minIntervalMs: 250,
  maxIntervalMs: 1000,
  /** Leave the CPU idle this many times the inference cost between frames. */
  idleFactor: 3,
  /** Average inference above this drops the pose model to save time. */
  dropPoseAboveMs: 220,
  frameWidth: 480,
  /** Give up on analysis after this many consecutive frame failures. */
  maxFrameErrors: 5,
} as const

export type RecorderPhase = 'off' | 'starting' | 'recording' | 'stopping' | 'error'
export type AnalysisPhase = 'idle' | 'loading' | 'running' | 'reduced' | 'unavailable'

export interface RecorderSnapshot {
  phase: RecorderPhase
  analysis: AnalysisPhase
  error: string | null
  stream: MediaStream | null
  startedAt: number | null
}

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
]

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type))
}

export interface RecorderOptions {
  onResult: (result: CoachResult) => void
  /** Model asset locations; defaults to this origin. */
  assets?: { wasmBase: string; faceModelUrl: string; poseModelUrl: string }
}

const DEFAULT_ASSETS = {
  wasmBase: __MEDIAPIPE_WASM_BASE__,
  faceModelUrl: '/models/presentation-coach/face_landmarker.task',
  poseModelUrl: '/models/presentation-coach/pose_landmarker_lite.task',
}

export class PresentationRecorder {
  private snapshot: RecorderSnapshot = {
    phase: 'off',
    analysis: 'idle',
    error: null,
    stream: null,
    startedAt: null,
  }
  private listeners = new Set<() => void>()
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private bytes = 0
  private samples: FrameSample[] = []
  private floor: FloorEvent[] = []
  private currentFloor: FloorState = 'idle'
  private worker: Worker | null = null
  private video: HTMLVideoElement | null = null
  private sampleTimer: ReturnType<typeof setTimeout> | null = null
  private limitTimer: ReturnType<typeof setTimeout> | null = null
  private frameInFlight = false
  private withPose = true
  private inferAverageMs = 0
  private frameErrors = 0
  private analysisDropped = false
  private stoppedReason: CoachResult['stoppedReason'] = null
  /** Bumped by every start and dispose, so a permission prompt that resolves late is ignored. */
  private generation = 0
  private readonly options: RecorderOptions

  constructor(options: RecorderOptions) {
    this.options = options
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  private update(patch: Partial<RecorderSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of this.listeners) listener()
  }

  private elapsed(): number {
    return this.snapshot.startedAt === null ? 0 : performance.now() - this.snapshot.startedAt
  }

  /** Record who holds the floor. Cheap; called on every change. */
  setFloor(state: FloorState) {
    this.currentFloor = state
    if (this.snapshot.phase !== 'recording') return
    const last = this.floor[this.floor.length - 1]
    if (last?.state === state) return
    this.floor.push({ t: this.elapsed(), state })
  }

  async start() {
    if (this.snapshot.phase === 'recording' || this.snapshot.phase === 'stopping') return
    const generation = ++this.generation
    if (!navigator.mediaDevices?.getUserMedia) {
      this.update({ phase: 'error', error: 'This browser cannot record from a camera.' })
      return
    }
    this.update({ phase: 'starting', error: null })

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 24 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      })
    } catch (error) {
      // Camera allowed, microphone refused or busy: a silent recording still
      // shows posture and gaze.
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } },
        })
      } catch {
        if (generation === this.generation) {
          this.update({ phase: 'error', error: describeMediaError(error) })
        }
        return
      }
    }
    // The view went away (or a newer start began) while the browser was
    // asking for permission. Release the camera rather than record unseen.
    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }

    const mimeType = pickMimeType()
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: RECORDING_LIMITS.videoBitsPerSecond,
        audioBitsPerSecond: RECORDING_LIMITS.audioBitsPerSecond,
      })
    } catch {
      stream.getTracks().forEach((track) => track.stop())
      this.update({ phase: 'error', error: 'This browser cannot record video.' })
      return
    }

    this.chunks = []
    this.bytes = 0
    this.samples = []
    this.floor = []
    this.stoppedReason = null
    this.analysisDropped = false
    this.frameErrors = 0
    this.withPose = true
    this.inferAverageMs = 0
    this.recorder = recorder

    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return
      this.chunks.push(event.data)
      this.bytes += event.data.size
      if (this.bytes >= RECORDING_LIMITS.maxBytes) this.stopForLimit()
    }
    recorder.onstop = () => this.finalize(stream, recorder.mimeType || mimeType || 'video/webm')

    // A track ending under us (camera unplugged, permission revoked) ends the
    // recording cleanly rather than leaving a recorder with no input.
    stream.getVideoTracks().forEach((track) => {
      track.onended = () => this.stop()
    })

    recorder.start(1000)
    const startedAt = performance.now()
    this.update({ phase: 'recording', stream, startedAt })
    this.floor.push({ t: 0, state: this.currentFloor })
    this.limitTimer = setTimeout(() => this.stopForLimit(), RECORDING_LIMITS.maxDurationMs)
    this.startAnalysis(stream)
  }

  private stopForLimit() {
    this.stoppedReason = 'limit'
    this.stop()
  }

  stop() {
    if (this.snapshot.phase !== 'recording' || !this.recorder) return
    this.update({ phase: 'stopping' })
    this.stopAnalysis()
    if (this.limitTimer) clearTimeout(this.limitTimer)
    this.limitTimer = null
    if (this.recorder.state !== 'inactive') this.recorder.stop()
  }

  /**
   * The view is going away. A recording in progress is finalized into the
   * store, so coming back to the hearing still shows it; a start still
   * waiting on the permission prompt is abandoned.
   */
  dispose() {
    if (this.snapshot.phase === 'starting') {
      this.generation += 1
      this.update({ phase: 'off' })
      return
    }
    this.stop()
  }

  private finalize(stream: MediaStream, mimeType: string) {
    stream.getTracks().forEach((track) => track.stop())
    const durationMs = this.elapsed()
    const blob = new Blob(this.chunks, { type: mimeType })
    this.chunks = []
    this.recorder = null
    const analysis: CoachResult['analysis'] =
      this.samples.length === 0 ? 'unavailable' : this.analysisDropped ? 'partial' : 'complete'
    this.options.onResult({
      url: URL.createObjectURL(blob),
      mimeType,
      sizeBytes: blob.size,
      durationMs,
      samples: this.samples,
      floor: this.floor,
      analysis,
      stoppedReason: this.stoppedReason,
    })
    this.samples = []
    this.floor = []
    this.update({ phase: 'off', stream: null, startedAt: null, analysis: 'idle' })
  }

  private startAnalysis(stream: MediaStream) {
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') {
      this.update({ analysis: 'unavailable' })
      return
    }
    this.update({ analysis: 'loading' })

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    void video.play().catch(() => undefined)
    this.video = video

    const worker = new Worker(new URL('./analysis/analysis.worker.ts', import.meta.url), {
      type: 'module',
      name: 'presentation-coach-analysis',
    })
    this.worker = worker
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.onWorkerMessage(event.data)
    worker.onerror = () => this.dropAnalysis()
    const assets = this.options.assets ?? DEFAULT_ASSETS
    const init: WorkerRequest = { type: 'init', ...assets }
    worker.postMessage(init)
  }

  private onWorkerMessage(message: WorkerResponse) {
    if (this.snapshot.phase !== 'recording') return
    switch (message.type) {
      case 'ready':
        this.withPose = message.pose
        this.update({ analysis: message.pose ? 'running' : 'reduced' })
        this.scheduleFrame(0)
        return
      case 'error':
        this.dropAnalysis()
        return
      case 'frame-error':
        this.frameInFlight = false
        this.frameErrors += 1
        if (this.frameErrors >= SAMPLING.maxFrameErrors) this.dropAnalysis()
        else this.scheduleFrame(SAMPLING.maxIntervalMs)
        return
      case 'sample': {
        this.frameInFlight = false
        this.frameErrors = 0
        this.samples.push(message.sample)
        // Exponential average, so one slow frame (GC, tab switch) does not
        // flip the mode.
        this.inferAverageMs =
          this.inferAverageMs === 0
            ? message.inferMs
            : this.inferAverageMs * 0.8 + message.inferMs * 0.2
        if (this.withPose && this.inferAverageMs > SAMPLING.dropPoseAboveMs) {
          this.withPose = false
          this.update({ analysis: 'reduced' })
        }
        const delay = Math.min(
          SAMPLING.maxIntervalMs,
          Math.max(SAMPLING.minIntervalMs, this.inferAverageMs * SAMPLING.idleFactor),
        )
        this.scheduleFrame(delay)
        return
      }
    }
  }

  private scheduleFrame(delayMs: number) {
    if (this.sampleTimer) clearTimeout(this.sampleTimer)
    this.sampleTimer = setTimeout(() => void this.sendFrame(), delayMs)
  }

  private async sendFrame() {
    const video = this.video
    const worker = this.worker
    if (!video || !worker || this.frameInFlight || this.snapshot.phase !== 'recording') return
    // A hidden tab has nothing worth measuring and timers are throttled anyway.
    if (document.hidden || video.readyState < 2 || video.videoWidth === 0) {
      this.scheduleFrame(SAMPLING.maxIntervalMs)
      return
    }
    this.frameInFlight = true
    const t = this.elapsed()
    try {
      const scale = SAMPLING.frameWidth / video.videoWidth
      const bitmap = await createImageBitmap(video, {
        resizeWidth: SAMPLING.frameWidth,
        resizeHeight: Math.round(video.videoHeight * scale),
        resizeQuality: 'low',
      })
      if (this.worker !== worker) {
        bitmap.close()
        return
      }
      const frame: WorkerRequest = { type: 'frame', t, bitmap, withPose: this.withPose }
      worker.postMessage(frame, [bitmap])
    } catch {
      this.frameInFlight = false
      this.scheduleFrame(SAMPLING.maxIntervalMs)
    }
  }

  private dropAnalysis() {
    this.analysisDropped = true
    this.stopAnalysis()
    this.update({ analysis: 'unavailable' })
  }

  private stopAnalysis() {
    if (this.sampleTimer) clearTimeout(this.sampleTimer)
    this.sampleTimer = null
    this.frameInFlight = false
    if (this.worker) {
      this.worker.postMessage({ type: 'close' } satisfies WorkerRequest)
      this.worker.terminate()
    }
    this.worker = null
    if (this.video) {
      this.video.pause()
      this.video.srcObject = null
    }
    this.video = null
  }
}

function describeMediaError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this device.'
  }
  if (name === 'NotReadableError') {
    return 'The camera is in use by another app. Close it and try again.'
  }
  return 'The camera could not be started.'
}
