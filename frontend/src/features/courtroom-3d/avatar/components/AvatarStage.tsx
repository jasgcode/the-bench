import type { ReactNode } from 'react'

/**
 * Lighting for a face.
 *
 * Three-point, because skin under a single light looks like plastic: a warm
 * key from above-front, a cool fill to keep the shadow side readable, and a
 * rim to lift the silhouette off a dark courtroom background. Warm over cool
 * is also just what a wood-panelled courtroom looks like.
 *
 * The hemisphere light and the stronger fill are for darker skin: with only a
 * 0.35 ambient, the preset faces with deep skin tones lost their features on
 * the shadow side while lighter faces still read.
 */
export function AvatarStage({ children }: { children: ReactNode }) {
  return (
    <>
      <ambientLight intensity={0.35} color="#f4ece2" />
      <hemisphereLight args={['#f6efe6', '#3a3440', 0.9]} />
      <directionalLight
        position={[2.4, 3.2, 3.6]}
        intensity={2.1}
        color="#fff2e0"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-3, 1.2, 2]} intensity={1.1} color="#cddcf5" />
      <directionalLight position={[0, 1.5, -3.5]} intensity={0.9} color="#e7d9ff" />
      {children}
    </>
  )
}
