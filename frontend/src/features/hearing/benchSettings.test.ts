import { describe, expect, it } from 'vitest'
import {
  applyValues,
  benchValues,
  boundOptionId,
  chooseOption,
  judgeSettingsPayload,
  matchingBenchId,
  rebaseTimers,
  resolveValues,
} from './benchSettings'
import { TEST_CATALOG as CATALOG } from './benchSettings.fixture'

const DEFAULT_TIMERS = { openingBlockSec: 120, interruptionDelaySec: 30 }
const TEN_MINUTES = 600

function setting(id: string) {
  const found = CATALOG.settings.find((candidate) => candidate.id === id)
  if (!found) throw new Error(`no setting ${id}`)
  return found
}

describe('bench settings', () => {
  it('reads a fresh form as the default bench', () => {
    const values = resolveValues(CATALOG, {}, DEFAULT_TIMERS, TEN_MINUTES)

    expect(values).toEqual({
      first_question_timing: ['after_opening'],
      answer_length: ['medium'],
      tone: ['neutral'],
      primary_focus: ['law'],
    })
    expect(matchingBenchId(CATALOG, values)).toBe('realistic')
  })

  it('reads a timer shortcut off the number the form holds', () => {
    const timing = setting('first_question_timing')

    expect(boundOptionId(timing, { ...DEFAULT_TIMERS, openingBlockSec: 0 }, TEN_MINUTES)).toBe(
      'immediately',
    )
    // "Late" is the final two minutes, wherever that falls.
    expect(boundOptionId(timing, { ...DEFAULT_TIMERS, openingBlockSec: 480 }, TEN_MINUTES)).toBe(
      'late',
    )
    // A hand-typed value is nobody's option.
    expect(
      boundOptionId(timing, { ...DEFAULT_TIMERS, openingBlockSec: 75 }, TEN_MINUTES),
    ).toBeNull()
  })

  it('a named bench sets the choices and both timers', () => {
    const hot = CATALOG.benches[1]!
    const next = applyValues(CATALOG, benchValues(CATALOG, hot), DEFAULT_TIMERS, TEN_MINUTES)

    expect(next.timers).toEqual({ openingBlockSec: 0, interruptionDelaySec: 20 })
    expect(next.chosen).toEqual({ tone: ['brusque'], primary_focus: ['law'] })
    const values = resolveValues(CATALOG, next.chosen, next.timers, TEN_MINUTES)
    expect(matchingBenchId(CATALOG, values)).toBe('hot_bench')
  })

  it('stops matching a bench once one setting is tuned', () => {
    const values = resolveValues(CATALOG, { tone: ['warm'] }, DEFAULT_TIMERS, TEN_MINUTES)

    expect(matchingBenchId(CATALOG, values)).toBeNull()
  })

  it('a hand-typed timer leaves its setting unchosen and the timer alone', () => {
    const timers = { openingBlockSec: 75, interruptionDelaySec: 30 }
    const values = resolveValues(CATALOG, {}, timers, TEN_MINUTES)

    expect(values.first_question_timing).toEqual([])
    expect(applyValues(CATALOG, values, timers, TEN_MINUTES).timers).toEqual(timers)
  })

  it('a multiple-choice setting keeps between its minimum and maximum', () => {
    const focus = setting('primary_focus')

    expect(chooseOption(focus, ['law'], 'facts')).toEqual(['law', 'facts'])
    // The last one cannot be removed.
    expect(chooseOption(focus, ['law'], 'law')).toEqual(['law'])
    // A third pick drops the earliest.
    expect(chooseOption(focus, ['law', 'facts'], 'remedy')).toEqual(['facts', 'remedy'])
    expect(chooseOption(focus, ['law', 'facts'], 'law')).toEqual(['facts'])
    expect(chooseOption(setting('tone'), ['neutral'], 'warm')).toEqual(['warm'])
  })

  it('moves a late first question when the argument gets longer', () => {
    const late = { openingBlockSec: 480, interruptionDelaySec: 30 }

    expect(rebaseTimers(CATALOG, late, 600, 900)).toEqual({
      openingBlockSec: 780,
      interruptionDelaySec: 30,
    })
    // A fixed opening does not move.
    expect(rebaseTimers(CATALOG, DEFAULT_TIMERS, 600, 900)).toEqual(DEFAULT_TIMERS)
    // Neither does a hand-typed one.
    const custom = { openingBlockSec: 75, interruptionDelaySec: 30 }
    expect(rebaseTimers(CATALOG, custom, 600, 900)).toEqual(custom)
  })

  it('sends every setting that is not a timer shortcut', () => {
    const values = resolveValues(CATALOG, { tone: ['warm'] }, DEFAULT_TIMERS, TEN_MINUTES)

    expect(judgeSettingsPayload(CATALOG, values)).toEqual({
      tone: ['warm'],
      primary_focus: ['law'],
    })
  })

  it('drops a saved choice the catalog no longer offers', () => {
    const values = resolveValues(CATALOG, { tone: ['furious'] }, DEFAULT_TIMERS, TEN_MINUTES)

    expect(values.tone).toEqual(['neutral'])
  })
})
