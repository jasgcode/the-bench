import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BenchSettings } from './BenchSettings'
import { resolveValues } from '../benchSettings'
import { TEST_CATALOG as CATALOG } from '../benchSettings.fixture'

const TIMERS = { openingBlockSec: 120, interruptionDelaySec: 30 }

function renderSettings(overrides: { tone?: string[]; openingBlockSec?: number } = {}) {
  const timers = { ...TIMERS, openingBlockSec: overrides.openingBlockSec ?? 120 }
  const onSettingChange = vi.fn()
  const onBenchSelect = vi.fn()
  render(
    <BenchSettings
      catalog={CATALOG}
      values={resolveValues(CATALOG, overrides.tone ? { tone: overrides.tone } : {}, timers, 600)}
      timers={timers}
      onSettingChange={onSettingChange}
      onBenchSelect={onBenchSelect}
    />,
  )
  return { onSettingChange, onBenchSelect }
}

describe('BenchSettings', () => {
  it('marks the bench the settings amount to and lets counsel pick another', () => {
    const { onBenchSelect } = renderSettings()
    const benches = screen.getByRole('radiogroup', { name: 'Start from a bench' })

    expect(within(benches).getByRole('radio', { name: 'Realistic appellate' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByText('A prepared, even-handed panel.')).toBeTruthy()

    fireEvent.click(within(benches).getByRole('radio', { name: 'Hot bench' }))
    expect(onBenchSelect).toHaveBeenCalledWith('hot_bench')
  })

  it('says the bench is custom once a setting is tuned', () => {
    renderSettings({ tone: ['warm'] })

    expect(screen.getByText('Custom bench')).toBeTruthy()
    const benches = screen.getByRole('radiogroup', { name: 'Start from a bench' })
    for (const bench of within(benches).getAllByRole('radio')) {
      expect(bench).toHaveAttribute('aria-checked', 'false')
    }
  })

  it('shows the starred settings and what the chosen option means', () => {
    const { onSettingChange } = renderSettings()
    const tone = screen.getByRole('radiogroup', { name: 'Tone' })

    expect(within(tone).getByRole('radio', { name: 'Neutral' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByText('Professional and even.')).toBeTruthy()

    fireEvent.click(within(tone).getByRole('radio', { name: 'Warm' }))
    expect(onSettingChange).toHaveBeenCalledWith('tone', ['warm'])
  })

  it('keeps the other settings behind More settings, grouped by section', () => {
    const { onSettingChange } = renderSettings()

    expect(screen.queryByRole('group', { name: 'Primary focus' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /more settings/i }))

    expect(screen.getByText('Content focus')).toBeTruthy()
    const focus = screen.getByRole('group', { name: 'Primary focus' })
    expect(within(focus).getByRole('button', { name: 'Law and precedent' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    fireEvent.click(within(focus).getByRole('button', { name: 'Remedy' }))
    expect(onSettingChange).toHaveBeenCalledWith('primary_focus', ['law', 'remedy'])
  })

  it('says when a timer was typed by hand instead of picked', () => {
    renderSettings({ openingBlockSec: 75 })

    expect(screen.getByText(/set by hand to 75 seconds/i)).toBeTruthy()
    const timing = screen.getByRole('radiogroup', { name: 'First question timing' })
    for (const option of within(timing).getAllByRole('radio')) {
      expect(option).toHaveAttribute('aria-checked', 'false')
    }
  })
})
