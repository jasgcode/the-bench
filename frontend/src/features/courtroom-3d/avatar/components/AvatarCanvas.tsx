import { Canvas } from '@react-three/fiber'
import { Suspense } from 'react'
import type { FaceAnimationInput } from '../hooks/useFaceAnimation'
import { AvatarStage } from './AvatarStage'
import { GltfJudge } from './GltfJudge'
import { PlaceholderJudge } from './PlaceholderJudge'

interface AvatarCanvasProps {
  animation: FaceAnimationInput
  /** GLB with ARKit morph targets. Falls back to the placeholder when absent. */
  modelUrl?: string
  label: string
}

/**
 * The WebGL host. Imported lazily by `JudgeAvatar` so three, R3F, and drei
 * stay out of the bundle every user downloads to read a transcript.
 */
export function AvatarCanvas({ animation, modelUrl, label }: AvatarCanvasProps) {
  return (
    <Canvas
      // Head and shoulders, the framing a portrait lens gives you. The long
      // focal length (narrow FOV, camera pulled back) is deliberate: a wide
      // lens up close distorts a face into a caricature.
      camera={{ position: [0, -0.35, 6.6], fov: 28 }}
      shadows
      // Capped: a face fills a small panel, and retina scaling here is the
      // difference between a free effect and a dropped transcript frame.
      dpr={[1, 1.75]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      // The transcript is the accessible surface; this is decoration on top.
      aria-hidden="true"
      role="presentation"
      data-testid="judge-avatar-canvas"
      data-label={label}
    >
      <AvatarStage>
        <Suspense fallback={<PlaceholderJudge animation={animation} />}>
          {modelUrl ? (
            <GltfJudge url={modelUrl} animation={animation} />
          ) : (
            <PlaceholderJudge animation={animation} />
          )}
        </Suspense>
      </AvatarStage>
    </Canvas>
  )
}
