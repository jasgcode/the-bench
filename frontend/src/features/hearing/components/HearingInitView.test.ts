import { fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { getAlphaHearingEntryPolicy } from '../hearingEntryPolicy'

vi.mock('@workos-inc/authkit-react', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, signIn: vi.fn() }),
}))

vi.mock('../hooks/useHearingSession', () => ({
  usePrepareHearing: () => ({
    isPending: false,
    isError: false,
    variables: undefined,
    mutateAsync: vi.fn(),
  }),
  useStartHearing: () => ({
    isPending: false,
    isError: false,
    variables: undefined,
    mutateAsync: vi.fn(),
  }),
  // The view reads the analysis off the session, so an unprepared session is
  // the default state every one of these cases starts from.
  useHearingSessionStore: (selector: (state: unknown) => unknown) =>
    selector({ sessions: {}, patchSession: () => {} }),
}))

vi.mock('../hooks/usePanelAgents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/usePanelAgents')>()
  return {
    ...actual,
    usePanelAgentCatalog: () => ({
      isLoading: false,
      isError: false,
      data: {
        agents: [
          {
            id: 'clarification_agent_',
            name: 'Clarification',
            color: '#F97316',
            description: 'Clarifies counsel positions.',
            triggers: [],
            example_questions: [],
            extra_prompt: '',
          },
        ],
        default_panel_ids: ['clarification_agent_'],
      },
    }),
  }
})

vi.mock('../hooks/useJudgeInstructions', () => ({
  useJudgeInstructionCatalog: () => ({ data: undefined, isError: false }),
}))

vi.mock('../hooks/useBenchVoices', () => ({
  useBenchVoices: () => ({ data: [] }),
}))

vi.mock('../hooks/useTranscriptionOptions', () => ({
  useTranscriptionOptions: () => ({
    data: { elevenlabs: false, elevenlabs_model: 'scribe_v2_realtime' },
  }),
}))

vi.mock('../../../api/hooks/useCourtGuides', () => ({
  useCourtGuides: () => ({ data: undefined, isError: false }),
}))

vi.mock('../../../api/hooks/useFeatureAvailability', () => ({
  useFeatureAvailability: () => ({ data: { debug_ui: true } }),
}))

vi.mock('../../../components/shared/AccountAccessGate', () => ({
  AccountAccessGate: ({ children }: { children: React.ReactNode }) => children,
}))

import { HearingInitView } from './HearingInitView'

describe('alpha hearing entry policy', () => {
  const completeInput = {
    hasPlaintiffBrief: true,
    hasDefenseBrief: true,
    isPending: false,
  }

  it('blocks complete hearing setup until the data policy is acknowledged', () => {
    expect(getAlphaHearingEntryPolicy({ ...completeInput, acceptedAlphaPolicy: false })).toEqual({
      kind: 'blocked',
      missing: ['data acknowledgement'],
    })
    expect(getAlphaHearingEntryPolicy({ ...completeInput, acceptedAlphaPolicy: true })).toEqual({
      kind: 'ready',
    })
  })

  it('keeps the start control disabled until the policy checkbox is checked', () => {
    const { container } = render(createElement(HearingInitView, { id: 'hearing-1' }))
    // An unprepared session offers to read the record; it only offers to begin
    // argument once the briefs have actually been analyzed.
    const begin = screen.getByRole('button', { name: /read the record/i })
    const fileInputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]')

    expect(
      screen.getByText(/still needed: appellant's brief, appellee's brief/i),
    ).toBeInTheDocument()

    fireEvent.change(fileInputs[0]!, { target: { files: [new File(['a'], 'a.pdf')] } })
    fireEvent.change(fileInputs[1]!, { target: { files: [new File(['b'], 'b.pdf')] } })
    // No panel instructions typed: the acknowledgement is the only thing left.
    expect(begin).toBeDisabled()
    expect(screen.getByText(/still needed: data acknowledgement/i)).toBeInTheDocument()

    // The acknowledgement step reports its own state. It used to sit in
    // warning colours whether or not the box was ticked.
    expect(screen.getByText('Required')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: /I will use only public/i }))
    expect(begin).toBeEnabled()
    expect(screen.getByText(/everything is ready/i)).toBeInTheDocument()
    expect(screen.getByText('Accepted')).toBeInTheDocument()
    expect(screen.queryByText('Required')).not.toBeInTheDocument()
  })

  it('accepts a brief dropped onto an upload target', () => {
    render(createElement(HearingInitView, { id: 'hearing-1' }))
    const plaintiffTarget = screen.getByText("Appellant's brief").closest('[data-filled]')
    const brief = new File(['brief'], 'motion.pdf', { type: 'application/pdf' })

    expect(plaintiffTarget).not.toBeNull()
    if (!plaintiffTarget) throw new Error('Plaintiff brief target is missing')
    fireEvent.drop(plaintiffTarget, { dataTransfer: { files: [brief] } })

    expect(screen.getByText('motion.pdf')).toBeInTheDocument()
    expect(plaintiffTarget).toHaveAttribute('data-filled', 'true')
  })

  it('rejects an unsupported file dropped onto a brief target', () => {
    render(createElement(HearingInitView, { id: 'hearing-1' }))
    const plaintiffTarget = screen.getByText("Appellant's brief").closest('[data-filled]')

    expect(plaintiffTarget).not.toBeNull()
    if (!plaintiffTarget) throw new Error('Plaintiff brief target is missing')
    fireEvent.drop(plaintiffTarget, {
      dataTransfer: { files: [new File(['notes'], 'notes.txt', { type: 'text/plain' })] },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Choose a PDF, DOC, or DOCX file.')
    expect(plaintiffTarget).toHaveAttribute('data-filled', 'false')
  })

  it('keeps a valid brief when an unsupported replacement is dropped', () => {
    render(createElement(HearingInitView, { id: 'hearing-1' }))
    const plaintiffTarget = screen.getByText("Appellant's brief").closest('[data-filled]')

    expect(plaintiffTarget).not.toBeNull()
    if (!plaintiffTarget) throw new Error('Plaintiff brief target is missing')
    fireEvent.drop(plaintiffTarget, {
      dataTransfer: { files: [new File(['brief'], 'motion.pdf')] },
    })
    fireEvent.drop(plaintiffTarget, {
      dataTransfer: { files: [new File(['notes'], 'notes.txt')] },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Keeping motion.pdf.')
    expect(plaintiffTarget).toHaveAttribute('data-filled', 'true')
  })
})
