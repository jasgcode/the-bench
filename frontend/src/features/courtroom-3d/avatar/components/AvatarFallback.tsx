import type { JudgeExpression } from '../expression'

const EXPRESSION_CAPTIONS: Record<JudgeExpression, string> = {
  neutral: 'The bench is listening.',
  attentive: 'The bench is following the argument closely.',
  skeptical: 'The bench appears unconvinced.',
  concerned: 'The bench looks troubled by this line.',
  approving: 'The bench seems satisfied with the answer.',
  stern: 'The bench is pressing hard.',
  thinking: 'The bench is weighing the answer.',
}

/**
 * What everyone without a usable GPU sees.
 *
 * It carries the same information the face does, in words, so the avatar never
 * becomes the only channel for how the bench is reacting.
 */
export function AvatarFallback({ expression }: { expression: JudgeExpression }) {
  return (
    <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-rail/40 p-6 text-center">
      <span aria-hidden="true" className="text-3xl">
        ⚖️
      </span>
      <p className="hearing-caption max-w-[18rem]">{EXPRESSION_CAPTIONS[expression]}</p>
    </div>
  )
}

export { EXPRESSION_CAPTIONS }
