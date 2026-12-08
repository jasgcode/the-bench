import { useId, useState } from 'react'
import type { QuestioningMode, UserRole } from '../types'
import { HearingSetupStep } from './HearingSetupStep'
import {
  DEFAULT_INTERRUPTION_DELAY_SEC,
  DEFAULT_OPENING_BLOCK_SEC,
  MAX_OPENING_BLOCK_SEC,
} from '../sessionLength'
import { Checkbox } from '../../../components/shared/Checkbox'
import { DisclosureIcon } from '../../../components/shared/icons'

// The lengths a new hearing can choose. Saved hearings keep whatever length
// they were created with (1, 20 and 30 minutes were once offered), so stored
// sessions hold a plain string and `sessionLengthToSeconds` parses any "Nmin".
export type SessionLength = '5min' | '10min' | '15min'

const SESSION_LENGTHS: { value: SessionLength; label: string }[] = [
  { value: '5min', label: '5 min' },
  { value: '10min', label: '10 min' },
  { value: '15min', label: '15 min' },
]

const USER_ROLES: { value: UserRole; label: string; detail: string }[] = [
  {
    value: 'appellant',
    label: 'Appellant',
    detail: 'You argue first. The bench holds its questions for the uninterrupted opening below.',
  },
  {
    value: 'appellee',
    label: 'Appellee',
    detail: 'The opening side has already argued. You answer it, open to questions from the start.',
  },
]

interface HearingConfigPanelProps {
  defaultOpen?: boolean
  sessionLength?: SessionLength
  onSessionLengthChange?: (value: SessionLength) => void
  questioningMode?: QuestioningMode
  onQuestioningModeChange?: (value: QuestioningMode) => void
  showDeliberation?: boolean
  onShowDeliberationChange?: (value: boolean) => void
  userRole?: UserRole
  onUserRoleChange?: (value: UserRole) => void
  interruptionDelaySec?: number
  onInterruptionDelaySecChange?: (value: number) => void
  openingBlockSec?: number
  onOpeningBlockSecChange?: (value: number) => void
  /** Gated on the backend's `debug_ui` feature flag. */
  showDebugOptions?: boolean
  kernelBackend?: boolean
  onKernelBackendChange?: (value: boolean) => void
}

export function HearingConfigPanel({
  defaultOpen = false,
  sessionLength: controlledSessionLength,
  onSessionLengthChange,
  questioningMode: controlledQuestioningMode = 'full_accuracy',
  onQuestioningModeChange,
  showDeliberation = false,
  onShowDeliberationChange,
  userRole: controlledUserRole,
  onUserRoleChange,
  interruptionDelaySec: controlledInterruptionDelaySec,
  onInterruptionDelaySecChange,
  openingBlockSec: controlledOpeningBlockSec,
  onOpeningBlockSecChange,
  showDebugOptions = false,
  kernelBackend = false,
  onKernelBackendChange,
}: HearingConfigPanelProps = {}) {
  const bodyId = useId()
  const switchId = useId()
  const deliberationId = useId()
  const delayId = useId()
  const openingBlockId = useId()
  const hotBenchId = useId()
  const kernelBackendId = useId()
  const [open, setOpen] = useState(defaultOpen)
  const [localSessionLength, setLocalSessionLength] = useState<SessionLength>('15min')
  const [localUserRole, setLocalUserRole] = useState<UserRole>('appellant')
  const [localDelay, setLocalDelay] = useState(DEFAULT_INTERRUPTION_DELAY_SEC)
  const [localOpeningBlock, setLocalOpeningBlock] = useState(DEFAULT_OPENING_BLOCK_SEC)
  const sessionLength = controlledSessionLength ?? localSessionLength
  const userRole = controlledUserRole ?? localUserRole
  const interruptionDelaySec = controlledInterruptionDelaySec ?? localDelay
  const delayText = String(interruptionDelaySec)
  const openingBlockSec = controlledOpeningBlockSec ?? localOpeningBlock
  const openingBlockText = String(openingBlockSec)
  // Not its own mode: the toggle is a shortcut for the two timing fields above
  // it, so what is sent to the backend is exactly what those fields show. That
  // also means the checkbox reflects hand-entered zeroes rather than
  // contradicting them.
  const hotBench = openingBlockSec === 0 && interruptionDelaySec === 0
  const [restoreTiming, setRestoreTiming] = useState<{ opening: number; delay: number } | null>(
    null,
  )

  function toggleHotBench(next: boolean) {
    if (next) {
      setRestoreTiming({ opening: openingBlockSec, delay: interruptionDelaySec })
      setLocalOpeningBlock(0)
      onOpeningBlockSecChange?.(0)
      setLocalDelay(0)
      onInterruptionDelaySecChange?.(0)
      return
    }
    const opening = restoreTiming?.opening || DEFAULT_OPENING_BLOCK_SEC
    const delay = restoreTiming?.delay ?? DEFAULT_INTERRUPTION_DELAY_SEC
    setLocalOpeningBlock(opening)
    onOpeningBlockSecChange?.(opening)
    setLocalDelay(delay)
    onInterruptionDelaySecChange?.(delay)
  }
  const fullAccuracy = controlledQuestioningMode === 'full_accuracy'
  // The whole plan in one line, so the step can stay closed on a form whose
  // defaults are already the alpha's shipping configuration.
  const selectedLabel = [
    USER_ROLES.find((option) => option.value === userRole)?.label,
    SESSION_LENGTHS.find((option) => option.value === sessionLength)?.label,
    fullAccuracy ? 'Full accuracy' : 'Latency first',
  ]
    .filter(Boolean)
    .join(' · ')

  function select(value: SessionLength) {
    setLocalSessionLength(value)
    onSessionLengthChange?.(value)
  }

  function selectRole(value: UserRole) {
    setLocalUserRole(value)
    onUserRoleChange?.(value)
  }

  function toggleQuestioningMode() {
    onQuestioningModeChange?.(fullAccuracy ? 'balanced' : 'full_accuracy')
  }

  return (
    <section
      data-open={open ? 'true' : 'false'}
      className="group/config rounded-lg border border-border bg-bg data-[open=true]:border-ink/15"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-purple-50/40"
      >
        <span className="flex items-center gap-3">
          <HearingSetupStep>2</HearingSetupStep>
          <span className="hearing-eyebrow">Plan the session</span>
        </span>
        <span className="flex items-center gap-3">
          <span className="hearing-label font-display">{selectedLabel}</span>
          <span
            data-open={open ? 'true' : 'false'}
            className="flex shrink-0 text-muted transition-transform duration-200 data-[open=true]:rotate-180"
          >
            <DisclosureIcon />
          </span>
        </span>
      </button>

      <div
        id={bodyId}
        className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-300 group-data-[open=true]/config:grid-rows-[1fr]"
      >
        <div className="overflow-hidden">
          <div className="border-t border-border px-6 py-5">
            <div>
              <p className="hearing-label" id={`${delayId}-role`}>
                Your role
              </p>
              <div
                role="radiogroup"
                aria-labelledby={`${delayId}-role`}
                className="mt-3 grid gap-3 sm:grid-cols-2"
              >
                {USER_ROLES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={option.value === userRole}
                    data-active={option.value === userRole ? 'true' : 'false'}
                    onClick={() => selectRole(option.value)}
                    className="rounded-lg border border-border px-4 py-3 text-left transition hover:bg-rail data-[active=true]:border-purple-700 data-[active=true]:bg-purple-50/50"
                  >
                    <span className="hearing-label block">{option.label}</span>
                    <span className="hearing-body-secondary mt-1 block">{option.detail}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5">
              <p className="hearing-label" id={`${delayId}-length`}>
                Argument length
              </p>
              <div
                role="radiogroup"
                aria-labelledby={`${delayId}-length`}
                className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-rail p-1"
              >
                {SESSION_LENGTHS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={option.value === sessionLength}
                    data-active={option.value === sessionLength ? 'true' : 'false'}
                    onClick={() => select(option.value)}
                    className="hearing-body-secondary rounded-md px-3 py-2 transition-colors hover:bg-bg hover:text-ink data-[active=true]:bg-ink data-[active=true]:text-bg data-[active=true]:shadow-sm"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5">
              <label htmlFor={openingBlockId} className="hearing-label block">
                Uninterrupted opening (seconds)
              </label>
              <p className="hearing-body-secondary mt-1">
                As appellant, how long you argue before the bench may ask anything. Zero opens the
                bench from your first sentence. Appellee skips this entirely.
              </p>
              <input
                id={openingBlockId}
                type="number"
                min={0}
                max={MAX_OPENING_BLOCK_SEC}
                value={openingBlockText}
                onChange={(event) => {
                  const raw = event.currentTarget.value
                  const next = raw.trim() === '' ? 0 : Number(raw)
                  if (!Number.isFinite(next)) return
                  setLocalOpeningBlock(next)
                  onOpeningBlockSecChange?.(next)
                }}
                onBlur={() => {
                  const clamped = Math.min(
                    Math.max(Math.round(openingBlockSec), 0),
                    MAX_OPENING_BLOCK_SEC,
                  )
                  if (clamped === openingBlockSec) return
                  setLocalOpeningBlock(clamped)
                  onOpeningBlockSecChange?.(clamped)
                }}
                className="hearing-input mt-3 w-full max-w-[12rem] rounded-lg border border-field-border bg-bg px-3 py-2"
              />
            </div>

            <div className="mt-5">
              <label htmlFor={delayId} className="hearing-label block">
                Judge interruption delay (seconds)
              </label>
              <p className="hearing-body-secondary mt-1">
                Applies once the opening block is over: after a judge asks a question, how long you
                can answer before the bench may cut in again. Zero lets it interrupt immediately.
              </p>
              <input
                id={delayId}
                type="number"
                min={0}
                max={300}
                value={delayText}
                onChange={(event) => {
                  const raw = event.currentTarget.value
                  // An empty field reads as 0 rather than NaN, but only the blur
                  // handler clamps, so a value can be typed digit by digit.
                  const next = raw.trim() === '' ? 0 : Number(raw)
                  if (!Number.isFinite(next)) return
                  setLocalDelay(next)
                  onInterruptionDelaySecChange?.(next)
                }}
                onBlur={() => {
                  const clamped = Math.min(Math.max(Math.round(interruptionDelaySec), 0), 300)
                  if (clamped === interruptionDelaySec) return
                  setLocalDelay(clamped)
                  onInterruptionDelaySecChange?.(clamped)
                }}
                className="hearing-input mt-3 w-full max-w-[12rem] rounded-lg border border-field-border bg-bg px-3 py-2"
              />
            </div>

            <div className="mt-5 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor={switchId} className="hearing-label block">
                  Full accuracy questioning
                </label>
                <p className="hearing-body-secondary mt-1">
                  Wait for the whole panel to finish, then rank every candidate question. Turn off
                  for a faster latency-first panel.
                </p>
              </div>
              <button
                id={switchId}
                type="button"
                role="switch"
                aria-checked={fullAccuracy}
                onClick={toggleQuestioningMode}
                className="
                  relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full
                  transition-colors data-[checked=true]:bg-purple-700 data-[checked=false]:bg-border
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700
                "
                data-checked={fullAccuracy ? 'true' : 'false'}
              >
                <span
                  aria-hidden="true"
                  className="
                    inline-block h-5 w-5 translate-x-0.5 rounded-full bg-bg shadow-sm
                    transition-transform data-[checked=true]:translate-x-[22px]
                  "
                  data-checked={fullAccuracy ? 'true' : 'false'}
                />
              </button>
            </div>

            {fullAccuracy && (
              <div className="mt-4 flex items-start gap-3 rounded-lg bg-rail px-4 py-3">
                <Checkbox
                  id={deliberationId}
                  checked={showDeliberation}
                  onChange={(next) => onShowDeliberationChange?.(next)}
                  className="mt-0.5"
                />
                <label htmlFor={deliberationId} className="min-w-0">
                  <span className="hearing-label block">Show bench deliberation</span>
                  <span className="hearing-body-secondary mt-0.5 block">
                    After each interruption, display every judge candidate question in the rail with
                    the spoken winner highlighted.
                  </span>
                </label>
              </div>
            )}

            <div className="mt-4 flex items-start gap-3">
              <Checkbox
                id={kernelBackendId}
                checked={kernelBackend}
                onChange={(next) => onKernelBackendChange?.(next)}
                className="mt-0.5"
              />
              <label htmlFor={kernelBackendId} className="min-w-0">
                <span className="hearing-label block">Use the engine&apos;s experimental path</span>
                <span className="hearing-body-secondary mt-0.5 block">
                  Asks the engine to run this hearing on its experimental path, if it has one. An
                  engine without one ignores this.
                </span>
              </label>
            </div>

            {showDebugOptions && (
              <div className="mt-4 rounded-lg border border-dashed border-field-border px-4 py-3">
                <span className="hearing-eyebrow block">Debug</span>
                <div className="mt-2 flex items-start gap-3">
                  <Checkbox
                    id={hotBenchId}
                    checked={hotBench}
                    onChange={toggleHotBench}
                    className="mt-0.5"
                  />
                  <label htmlFor={hotBenchId} className="min-w-0">
                    <span className="hearing-label block">Interrupt immediately</span>
                    <span className="hearing-body-secondary mt-0.5 block">
                      Zeroes both timers above, so the bench may cut in as soon as you have made an
                      argument it can answer, and again straight after each answer. For testing the
                      panel without arguing through an opening.
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
