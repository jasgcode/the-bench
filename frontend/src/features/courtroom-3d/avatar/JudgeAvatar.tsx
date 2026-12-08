import { lazy, Suspense } from 'react'
import { deviceCapabilities, shouldRenderAvatar } from './capabilities'
import { AvatarFallback } from './components/AvatarFallback'
import type { JudgeExpression } from './expression'
import { useReducedMotion } from './hooks/useReducedMotion'
import { moodFromBench, type BenchSignals } from './judgeMood'

// three plus R3F is ~936kB, ~250kB gzipped, before a model is even fetched.
// Nobody pays that to read a transcript with the avatar switched off.
const AvatarCanvas = lazy(() =>
  import('./components/AvatarCanvas').then((module) => ({ default: module.AvatarCanvas })),
)

export interface JudgeAvatarProps {
  /** Live signals from the hearing. Translated to an expression internally. */
  signals: BenchSignals
  /** GLB with ARKit morph targets; omit for the built-in placeholder head. */
  modelUrl?: string
  /** Screen-reader label for the surrounding region. */
  label?: string
  /**
   * Draw the avatar's own rounded card. Off when a host such as the hearing
   * stage already supplies the frame and wants the face edge to edge.
   */
  framed?: boolean
}

/**
 * The judge's face during a hearing.
 *
 * Everything about whether 3D is a good idea on this device is decided here,
 * so callers can mount it unconditionally and get a sensible result on a
 * ten-year-old laptop.
 */
export function JudgeAvatar({
  signals,
  modelUrl,
  label = 'Judge avatar',
  framed = true,
}: JudgeAvatarProps) {
  const device = deviceCapabilities()
  const reducedMotion = useReducedMotion()
  const mood = moodFromBench(signals)

  if (!shouldRenderAvatar(device)) {
    return <AvatarFallback expression={mood.expression} />
  }

  const animation = {
    expression: mood.expression,
    intensity: mood.intensity,
    lipSync: signals.speaking,
    reducedMotion,
  }

  return (
    <div
      className={
        framed
          ? 'h-full min-h-[12rem] overflow-hidden rounded-xl border border-border bg-rail/40'
          : 'h-full w-full'
      }
    >
      <Suspense fallback={<AvatarFallback expression={mood.expression} />}>
        <AvatarCanvas animation={animation} modelUrl={modelUrl} label={label} />
      </Suspense>
    </div>
  )
}

export type { BenchSignals, JudgeExpression }
