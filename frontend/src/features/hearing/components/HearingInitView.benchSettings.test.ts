import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

// The bench counsel picks at setup has to reach the session the hearing is
// started from: the choices as `judgeSettings`, and the two timer shortcuts as
// the numbers the config frame already sends.

const harness = vi.hoisted(() => ({
  state: { sessions: {} as Record<string, unknown>, patchSession: () => {} },
  prepare: vi.fn(),
}))

vi.mock('@workos-inc/authkit-react', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, signIn: vi.fn() }),
}))

vi.mock('../hooks/useHearingSession', () => ({
  usePrepareHearing: () => ({
    isPending: false,
    isError: false,
    variables: undefined,
    mutateAsync: harness.prepare,
  }),
  useStartHearing: () => ({
    isPending: false,
    isError: false,
    variables: undefined,
    mutateAsync: vi.fn(),
  }),
  useHearingSessionStore: (selector: (state: unknown) => unknown) => selector(harness.state),
}))

vi.mock('../hooks/usePanelAgents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/usePanelAgents')>()
  return {
    ...actual,
    usePanelAgentCatalog: () => ({
      isLoading: false,
      isError: false,
      data: { agents: [], default_panel_ids: [] },
    }),
  }
})

vi.mock('../hooks/useJudgeInstructions', async () => {
  const { TEST_CATALOG } = await import('../benchSettings.fixture')
  return { useJudgeInstructionCatalog: () => ({ data: TEST_CATALOG, isError: false }) }
})

vi.mock('../hooks/useBenchVoices', () => ({
  useBenchVoices: () => ({
    data: [{ id: 'measured', name: 'Measured', description: 'Low and unhurried.' }],
  }),
}))

vi.mock('../hooks/useTranscriptionOptions', () => ({
  useTranscriptionOptions: () => ({
    data: { elevenlabs: true, elevenlabs_model: 'scribe_v2_realtime' },
  }),
}))

vi.mock('../../../api/hooks/useCourtGuides', () => ({
  useCourtGuides: () => ({ data: undefined, isError: false }),
}))

vi.mock('../../../api/hooks/useFeatureAvailability', () => ({
  useFeatureAvailability: () => ({ data: { debug_ui: false } }),
}))

vi.mock('../../../components/shared/AccountAccessGate', () => ({
  AccountAccessGate: ({ children }: { children: React.ReactNode }) => children,
}))

import { HearingInitView } from './HearingInitView'

function readTheRecord(view: ReturnType<typeof render>) {
  const inputs = view.container.querySelectorAll<HTMLInputElement>('input[type="file"]')
  fireEvent.change(inputs[0]!, { target: { files: [new File(['a'], 'a.pdf')] } })
  fireEvent.change(inputs[1]!, { target: { files: [new File(['b'], 'b.pdf')] } })
  fireEvent.click(screen.getByRole('checkbox', { name: /I will use only public/i }))
  fireEvent.click(screen.getByRole('button', { name: /read the record/i }))
}

describe('the bench voice on the setup form', () => {
  it('starts a hearing on the standard voice unless counsel opts in', async () => {
    harness.prepare.mockReset().mockResolvedValue(undefined)
    const view = render(createElement(HearingInitView, { id: 'hearing-voice-1' }))

    expect(screen.getByRole('radio', { name: /Standard voice/ })).toBeChecked()
    readTheRecord(view)

    await waitFor(() => expect(harness.prepare).toHaveBeenCalled())
    expect(harness.prepare.mock.calls[0]![0]).toMatchObject({ benchVoice: null })
  })

  it('sends the voice counsel opted in to', async () => {
    harness.prepare.mockReset().mockResolvedValue(undefined)
    const view = render(createElement(HearingInitView, { id: 'hearing-voice-2' }))

    fireEvent.click(screen.getByRole('radio', { name: /Measured/ }))
    readTheRecord(view)

    await waitFor(() => expect(harness.prepare).toHaveBeenCalled())
    expect(harness.prepare.mock.calls[0]![0]).toMatchObject({ benchVoice: 'measured' })
  })
})

describe('the transcriber on the setup form', () => {
  it('starts a hearing on the standard transcriber unless counsel opts in', async () => {
    harness.prepare.mockReset().mockResolvedValue(undefined)
    const view = render(createElement(HearingInitView, { id: 'hearing-stt-1' }))

    expect(screen.getByRole('radio', { name: /Standard transcription/ })).toBeChecked()
    readTheRecord(view)

    await waitFor(() => expect(harness.prepare).toHaveBeenCalled())
    expect(harness.prepare.mock.calls[0]![0]).toMatchObject({ transcriber: null })
  })

  it('sends ElevenLabs when counsel opts in to it', async () => {
    harness.prepare.mockReset().mockResolvedValue(undefined)
    const view = render(createElement(HearingInitView, { id: 'hearing-stt-2' }))

    fireEvent.click(screen.getByRole('radio', { name: /ElevenLabs Scribe/ }))
    readTheRecord(view)

    await waitFor(() => expect(harness.prepare).toHaveBeenCalled())
    expect(harness.prepare.mock.calls[0]![0]).toMatchObject({ transcriber: 'elevenlabs' })
  })
})

describe('judge instructions on the setup form', () => {
  it('starts a fresh hearing on the default bench', async () => {
    harness.prepare.mockReset().mockResolvedValue(undefined)
    const view = render(createElement(HearingInitView, { id: 'hearing-1' }))

    expect(screen.getByRole('radio', { name: 'Realistic appellate' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    readTheRecord(view)

    await waitFor(() => expect(harness.prepare).toHaveBeenCalled())
    expect(harness.prepare.mock.calls[0]![0]).toMatchObject({
      judgeSettings: { tone: ['neutral'], primary_focus: ['law'] },
      openingBlockSec: 120,
      interruptionDelaySec: 30,
    })
  })

  it('sends the bench counsel picked, with its timers, and a setting tuned after', async () => {
    harness.prepare.mockReset().mockResolvedValue(undefined)
    const view = render(createElement(HearingInitView, { id: 'hearing-2' }))

    fireEvent.click(screen.getByRole('radio', { name: 'Hot bench' }))
    expect(screen.getByRole('radio', { name: 'Hot bench' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Warm' }))
    expect(screen.getByText('Custom bench')).toBeInTheDocument()
    readTheRecord(view)

    await waitFor(() => expect(harness.prepare).toHaveBeenCalled())
    expect(harness.prepare.mock.calls[0]![0]).toMatchObject({
      judgeSettings: { tone: ['warm'], primary_focus: ['law'] },
      openingBlockSec: 0,
      interruptionDelaySec: 20,
    })
  })
})
