// First, so the guard is in place before MediaPipe can reach the network.
import { installSameOriginGuard } from './networkGuard'
import {
  FaceLandmarker,
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'
import type { FrameSample, Point2 } from '../types'
import { eyeDirectionFromBlendshapes, headAnglesFromMatrix } from './headPose'
import type { WorkerRequest, WorkerResponse } from './protocol'

// The landmark models run here, off the main thread, on the CPU delegate.
// The GPU delegate would be faster but would share the GPU with the 3D judge,
// and a dropped frame in the judge is more noticeable than a slower sample.
//
// Frames arrive as ImageBitmaps transferred from the page and are closed as
// soon as they are read. Only numbers go back out.

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse): void
}
const scope = self as unknown as WorkerScope
installSameOriginGuard()

let face: FaceLandmarker | null = null
let pose: PoseLandmarker | null = null
let lastTimestamp = -1

const VISIBLE = 0.5
// BlazePose indices.
const LEFT_SHOULDER = 11
const RIGHT_SHOULDER = 12
const LEFT_WRIST = 15
const RIGHT_WRIST = 16
// Face mesh nose tip.
const NOSE_TIP = 1

function visiblePoint(landmark: NormalizedLandmark | undefined): Point2 | null {
  if (!landmark || (landmark.visibility ?? 0) < VISIBLE) return null
  // A wrist below the frame is extrapolated, not seen.
  if (landmark.x < 0 || landmark.x > 1 || landmark.y < 0 || landmark.y > 1) return null
  return { x: landmark.x, y: landmark.y }
}

async function init(request: Extract<WorkerRequest, { type: 'init' }>) {
  const fileset = await FilesetResolver.forVisionTasks(request.wasmBase, true)
  face = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: request.faceModelUrl, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  })
  // Pose is a nice-to-have: without it there are no gesture or posture
  // numbers, but gaze and nods still work.
  try {
    pose = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: request.poseModelUrl, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
    })
  } catch {
    pose = null
  }
  scope.postMessage({ type: 'ready', pose: pose !== null })
}

function analyse(request: Extract<WorkerRequest, { type: 'frame' }>): FrameSample {
  const { bitmap, t } = request
  // detectForVideo requires strictly increasing timestamps.
  const timestamp = Math.max(Math.round(t), lastTimestamp + 1)
  lastTimestamp = timestamp

  const sample: FrameSample = {
    t,
    face: false,
    yaw: 0,
    pitch: 0,
    eyeH: 0,
    eyeV: 0,
    nose: null,
    wristL: null,
    wristR: null,
    shoulderWidth: null,
    shoulderTiltDeg: null,
  }

  const faceResult = face?.detectForVideo(bitmap, timestamp)
  const landmarks = faceResult?.faceLandmarks[0]
  const matrix = faceResult?.facialTransformationMatrixes?.[0]
  if (landmarks && matrix) {
    const { yaw, pitch } = headAnglesFromMatrix(matrix.data)
    const { eyeH, eyeV } = eyeDirectionFromBlendshapes(
      faceResult.faceBlendshapes?.[0]?.categories ?? [],
    )
    const nose = landmarks[NOSE_TIP]
    Object.assign(sample, {
      face: true,
      yaw,
      pitch,
      eyeH,
      eyeV,
      nose: nose ? { x: nose.x, y: nose.y } : null,
    })
  }

  if (pose && request.withPose) {
    const body = pose.detectForVideo(bitmap, timestamp).landmarks[0]
    if (body) {
      const left = visiblePoint(body[LEFT_SHOULDER])
      const right = visiblePoint(body[RIGHT_SHOULDER])
      if (left && right) {
        sample.shoulderWidth = Math.hypot(right.x - left.x, right.y - left.y)
        const tilt = (Math.atan2(right.y - left.y, right.x - left.x) * 180) / Math.PI
        // Fold to -90..90 so mirrored left/right does not read as a 180 tilt.
        sample.shoulderTiltDeg = tilt > 90 ? tilt - 180 : tilt < -90 ? tilt + 180 : tilt
      }
      sample.wristL = visiblePoint(body[LEFT_WRIST])
      sample.wristR = visiblePoint(body[RIGHT_WRIST])
    }
  }

  bitmap.close()
  return sample
}

scope.onmessage = (event) => {
  const request = event.data
  if (request.type === 'init') {
    init(request).catch((error: unknown) => {
      scope.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not load the analysis model.',
      })
    })
    return
  }
  if (request.type === 'frame') {
    if (!face) {
      request.bitmap.close()
      return
    }
    const started = performance.now()
    try {
      const sample = analyse(request)
      scope.postMessage({ type: 'sample', sample, inferMs: performance.now() - started })
    } catch (error) {
      request.bitmap.close()
      scope.postMessage({
        type: 'frame-error',
        message: error instanceof Error ? error.message : 'Frame analysis failed.',
      })
    }
    return
  }
  // close
  face?.close()
  pose?.close()
  face = null
  pose = null
}
