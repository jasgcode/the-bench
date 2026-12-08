import type { FrameSample } from '../types'

/** Page → worker. A frame is transferred, not copied, and never leaves the device. */
export type WorkerRequest =
  | { type: 'init'; wasmBase: string; faceModelUrl: string; poseModelUrl: string }
  | { type: 'frame'; t: number; bitmap: ImageBitmap; withPose: boolean }
  | { type: 'close' }

/** Worker → page. Numbers only. */
export type WorkerResponse =
  | { type: 'ready'; pose: boolean }
  | { type: 'error'; message: string }
  | { type: 'frame-error'; message: string }
  | { type: 'sample'; sample: FrameSample; inferMs: number }
