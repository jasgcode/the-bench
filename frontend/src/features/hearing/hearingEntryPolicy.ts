import type { UserRole } from './types'

export type HearingEntryRequirement =
  | "appellant's brief"
  | "appellee's brief"
  | 'your brief'
  | 'data acknowledgement'

export type AlphaHearingEntryPolicy =
  | { kind: 'ready' }
  | { kind: 'pending' }
  | {
      kind: 'blocked'
      missing: readonly [HearingEntryRequirement, ...HearingEntryRequirement[]]
    }

/**
 * Panel instructions are deliberately absent from this list. Every judge ships
 * with a full prompt, so a hearing with no instructions is a valid hearing on
 * the panel defaults, not an incomplete one. Requiring them made counsel invent
 * a sentence to get past the form.
 */
export function getAlphaHearingEntryPolicy({
  hasPlaintiffBrief,
  hasDefenseBrief,
  acceptedAlphaPolicy,
  isPending,
  generateOpposingBrief = false,
  userRole = 'appellant',
}: {
  hasPlaintiffBrief: boolean
  hasDefenseBrief: boolean
  acceptedAlphaPolicy: boolean
  isPending: boolean
  /** Only counsel's own brief is needed; The Bench drafts the other. */
  generateOpposingBrief?: boolean
  userRole?: UserRole
}): AlphaHearingEntryPolicy {
  if (isPending) return { kind: 'pending' }

  const missing: HearingEntryRequirement[] = []
  if (generateOpposingBrief) {
    const hasOwnBrief = userRole === 'appellant' ? hasPlaintiffBrief : hasDefenseBrief
    if (!hasOwnBrief) missing.push('your brief')
  } else {
    if (!hasPlaintiffBrief) missing.push("appellant's brief")
    if (!hasDefenseBrief) missing.push("appellee's brief")
  }
  if (!acceptedAlphaPolicy) missing.push('data acknowledgement')

  const [first, ...rest] = missing
  return first === undefined ? { kind: 'ready' } : { kind: 'blocked', missing: [first, ...rest] }
}
