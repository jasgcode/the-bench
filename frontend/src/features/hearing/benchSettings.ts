import type { components } from '../../api/types'

/**
 * Judge instructions on the setup form: which option counsel picked for each
 * bench setting, and how two of those settings map onto timers the form
 * already holds as numbers.
 *
 * The catalog (settings, options, named benches) comes from
 * `GET /api/judge-instructions`; nothing about it is hard-coded here.
 */
export type JudgeInstructionCatalog = components['schemas']['JudgeInstructionsResponse']
export type JudgeSetting = components['schemas']['SettingEntry']
export type JudgeSettingOption = components['schemas']['OptionEntry']
export type JudgeBench = components['schemas']['BenchEntry']

/** Chosen option ids per setting id. */
export type JudgeSettingValues = Record<string, string[]>

/**
 * The two timers a "bound" setting is a shortcut for. The config frame sends
 * these numbers, so they stay the single source of truth and the picker only
 * reflects them.
 */
export interface BenchTimers {
  openingBlockSec: number
  interruptionDelaySec: number
}

/** What a bound option sets its timer to, for a hearing of this length. */
export function boundSeconds(option: JudgeSettingOption, sessionSeconds: number): number {
  if (typeof option.seconds === 'number') return option.seconds
  return Math.max(0, sessionSeconds - (option.seconds_before_end ?? 0))
}

function timerFor(setting: JudgeSetting, timers: BenchTimers): number {
  return setting.binds === 'opening_block' ? timers.openingBlockSec : timers.interruptionDelaySec
}

/** The option a bound setting's timer currently equals, or null for a hand-typed value. */
export function boundOptionId(
  setting: JudgeSetting,
  timers: BenchTimers,
  sessionSeconds: number,
): string | null {
  const seconds = timerFor(setting, timers)
  const match = setting.options.find((option) => boundSeconds(option, sessionSeconds) === seconds)
  return match?.id ?? null
}

/**
 * Every setting's current choice: bound settings read off the timers (empty
 * when the number matches no option), the rest from counsel's picks, falling
 * back to the catalog default.
 */
export function resolveValues(
  catalog: JudgeInstructionCatalog,
  chosen: JudgeSettingValues,
  timers: BenchTimers,
  sessionSeconds: number,
): JudgeSettingValues {
  const values: JudgeSettingValues = {}
  for (const setting of catalog.settings) {
    if (setting.binds) {
      const id = boundOptionId(setting, timers, sessionSeconds)
      values[setting.id] = id ? [id] : []
      continue
    }
    const known = (chosen[setting.id] ?? []).filter((id) =>
      setting.options.some((option) => option.id === id),
    )
    values[setting.id] =
      known.length >= setting.min ? known.slice(0, setting.max) : [...setting.default]
  }
  return values
}

/** A named bench as a full set of choices: its own values over the defaults. */
export function benchValues(
  catalog: JudgeInstructionCatalog,
  bench: JudgeBench,
): JudgeSettingValues {
  const values: JudgeSettingValues = {}
  for (const setting of catalog.settings) {
    values[setting.id] = [...(bench.values[setting.id] ?? setting.default)]
  }
  return values
}

function sameChoice(a: readonly string[] = [], b: readonly string[] = []): boolean {
  return a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n')
}

/** The named bench these choices amount to, or null once counsel has tuned any of them. */
export function matchingBenchId(
  catalog: JudgeInstructionCatalog,
  values: JudgeSettingValues,
): string | null {
  const match = catalog.benches.find((bench) => {
    const wanted = benchValues(catalog, bench)
    return catalog.settings.every((setting) => sameChoice(values[setting.id], wanted[setting.id]))
  })
  return match?.id ?? null
}

/**
 * One click on an option. A single-choice setting takes the option. A
 * multiple-choice setting toggles it: the last one cannot be removed, and
 * picking one past the limit drops the earliest pick.
 */
export function chooseOption(
  setting: JudgeSetting,
  current: readonly string[],
  optionId: string,
): string[] {
  if (setting.kind !== 'multi') return [optionId]
  if (current.includes(optionId)) {
    return current.length > setting.min ? current.filter((id) => id !== optionId) : [...current]
  }
  const next = [...current, optionId]
  return next.length > setting.max ? next.slice(next.length - setting.max) : next
}

/**
 * Split a full set of choices into what the form stores: the picks for
 * ordinary settings, and the two timers the bound settings stand for.
 * A bound setting with no choice leaves its timer where it is.
 */
export function applyValues(
  catalog: JudgeInstructionCatalog,
  values: JudgeSettingValues,
  timers: BenchTimers,
  sessionSeconds: number,
): { chosen: JudgeSettingValues; timers: BenchTimers } {
  const chosen: JudgeSettingValues = {}
  const next: BenchTimers = { ...timers }
  for (const setting of catalog.settings) {
    const picked = values[setting.id] ?? []
    if (!setting.binds) {
      chosen[setting.id] = [...picked]
      continue
    }
    const option = setting.options.find((candidate) => candidate.id === picked[0])
    if (!option) continue
    const seconds = boundSeconds(option, sessionSeconds)
    if (setting.binds === 'opening_block') next.openingBlockSec = seconds
    else next.interruptionDelaySec = seconds
  }
  return { chosen, timers: next }
}

/**
 * Timers after the hearing's length changes. An option measured from the end
 * of the argument ("Late: the final two minutes") moves with the length, so
 * the choice counsel made survives; every other value is a plain number of
 * seconds and stays put.
 */
export function rebaseTimers(
  catalog: JudgeInstructionCatalog,
  timers: BenchTimers,
  previousSessionSeconds: number,
  sessionSeconds: number,
): BenchTimers {
  const before = resolveValues(catalog, {}, timers, previousSessionSeconds)
  return applyValues(catalog, before, timers, sessionSeconds).timers
}

/** The `judge_settings` object for the hearing socket: every setting that is not a timer shortcut. */
export function judgeSettingsPayload(
  catalog: JudgeInstructionCatalog,
  values: JudgeSettingValues,
): JudgeSettingValues {
  const payload: JudgeSettingValues = {}
  for (const setting of catalog.settings) {
    if (setting.binds) continue
    payload[setting.id] = [...(values[setting.id] ?? setting.default)]
  }
  return payload
}

const SECTION_TITLES: Record<string, string> = {
  timing: 'Timing and interruptions',
  attitude: 'Attitude',
  content: 'Content focus',
  responses: 'How the judge handles your answers',
  court: 'Court and difficulty',
}

export function sectionTitle(section: string): string {
  return SECTION_TITLES[section] ?? section
}
