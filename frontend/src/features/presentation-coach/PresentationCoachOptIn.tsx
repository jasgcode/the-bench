import { useId } from 'react'
import { Checkbox } from '../../components/shared/Checkbox'
import { useCoachStore } from './coachStore'

/**
 * The setup-page opt-in. Off by default: the camera is never touched unless
 * the student ticks this box.
 */
export function PresentationCoachOptIn({ hearingId }: { hearingId: string }) {
  const optedIn = useCoachStore((s) => Boolean(s.optedIn[hearingId]))
  const setOptedIn = useCoachStore((s) => s.setOptedIn)
  const descriptionId = useId()

  return (
    <label className="flex cursor-pointer gap-3 rounded-lg border border-ink/20 bg-bg px-4 py-3 shadow-sm">
      <Checkbox
        checked={optedIn}
        onChange={(value) => setOptedIn(hearingId, value)}
        aria-describedby={descriptionId}
        className="mt-0.5"
      />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="hearing-eyebrow">Presentation coach (optional)</span>
        <span id={descriptionId} className="hearing-body-secondary">
          Record yourself on camera while you argue, then replay it with notes on eye contact,
          nodding while judges speak, hand gestures, and posture. The video and its analysis stay in
          this browser: nothing from your camera is uploaded to The Bench or to any AI provider. The
          recording is gone when you close or refresh the tab unless you download it.
        </span>
      </span>
    </label>
  )
}
