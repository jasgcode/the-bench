import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BenchPromptEditor } from './BenchPromptEditor'
import type { PanelAgent } from '../types'
import { resolveValues } from '../benchSettings'
import { TEST_CATALOG } from '../benchSettings.fixture'

const AGENTS: PanelAgent[] = [
  {
    id: 'clarification_agent_',
    name: 'Clarification',
    color: '#F97316',
    description: 'Clarifies counsel positions.',
    triggers: ['ambiguous term'],
    example_questions: ['Counsel, define that term?'],
    extra_prompt: '',
  },
]

describe('BenchPromptEditor', () => {
  it('renders panel instructions and expands an agent prompt editor', () => {
    const onPanelInstructionsChange = vi.fn()
    const onAgentFieldChange = vi.fn()

    render(
      <BenchPromptEditor
        panelInstructions=""
        onPanelInstructionsChange={onPanelInstructionsChange}
        agents={AGENTS}
        onAgentFieldChange={onAgentFieldChange}
        baseAgents={AGENTS}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText(/temperament, doctrinal focus/i), {
      target: { value: 'Focus on standard of review.' },
    })
    expect(onPanelInstructionsChange).toHaveBeenCalledWith('Focus on standard of review.')

    // Per-judge prompts sit behind the advanced disclosure, closed by default
    // whenever no agent carries an override.
    expect(screen.queryByLabelText('Personality')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /advanced/i }))

    // Every part of the judge's prompt is editable, not an appended note.
    fireEvent.change(screen.getByLabelText('Personality'), {
      target: { value: 'Impatient with unpreserved arguments.' },
    })
    expect(onAgentFieldChange).toHaveBeenCalledWith(
      'clarification_agent_',
      'description',
      'Impatient with unpreserved arguments.',
    )

    fireEvent.change(screen.getByLabelText('Interrupts on'), {
      target: { value: 'waiver\nstandard of review' },
    })
    expect(onAgentFieldChange).toHaveBeenCalledWith(
      'clarification_agent_',
      'triggers',
      'waiver\nstandard of review',
    )

    fireEvent.change(screen.getByLabelText('Additional instructions'), {
      target: { value: 'Ask only about the record.' },
    })
    expect(onAgentFieldChange).toHaveBeenCalledWith(
      'clarification_agent_',
      'extra_prompt',
      'Ask only about the record.',
    )
  })

  it('opens the advanced panel when a restored agent already carries an override', () => {
    render(
      <BenchPromptEditor
        panelInstructions=""
        onPanelInstructionsChange={vi.fn()}
        agents={AGENTS.map((agent) => ({ ...agent, extra_prompt: 'Ask only about the record.' }))}
        onAgentFieldChange={vi.fn()}
        baseAgents={AGENTS}
      />,
    )

    expect(screen.getByLabelText('Additional instructions')).toBeTruthy()
    expect(screen.getByText('1 of 1 customised')).toBeTruthy()
  })

  it('shows the bench settings above the free-text box when the catalog is there', () => {
    const onBenchSelect = vi.fn()
    const timers = { openingBlockSec: 120, interruptionDelaySec: 30 }

    render(
      <BenchPromptEditor
        panelInstructions=""
        onPanelInstructionsChange={vi.fn()}
        agents={AGENTS}
        baseAgents={AGENTS}
        onAgentFieldChange={vi.fn()}
        benchSettings={{
          catalog: TEST_CATALOG,
          values: resolveValues(TEST_CATALOG, {}, timers, 600),
          timers,
          onSettingChange: vi.fn(),
          onBenchSelect,
        }}
      />,
    )

    fireEvent.click(screen.getByRole('radio', { name: 'Hot bench' }))

    expect(onBenchSelect).toHaveBeenCalledWith('hot_bench')
    expect(screen.getByPlaceholderText(/temperament, doctrinal focus/i)).toBeTruthy()
  })

  it('still takes free-text instructions when the settings could not be loaded', () => {
    render(
      <BenchPromptEditor
        panelInstructions=""
        onPanelInstructionsChange={vi.fn()}
        agents={AGENTS}
        baseAgents={AGENTS}
        onAgentFieldChange={vi.fn()}
      />,
    )

    expect(screen.queryByText('Judge instructions')).toBeNull()
    expect(screen.getByPlaceholderText(/temperament, doctrinal focus/i)).toBeTruthy()
  })
})
