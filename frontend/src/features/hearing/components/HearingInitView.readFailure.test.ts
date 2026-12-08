import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

// A failed read used to set the "skip the review" flag and never clear it, so
// the next successful read showed no review and saved the hearing without its
// brief analysis.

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
  useFeatureAvailability: () => ({ data: { debug_ui: false } }),
}))

vi.mock('../../../components/shared/AccountAccessGate', () => ({
  AccountAccessGate: ({ children }: { children: React.ReactNode }) => children,
}))

import { HearingInitView } from './HearingInitView'

const analysis = {
  parties: ['Dana Whitfield'],
  claims: ['The dog sniff was a search'],
  citedCases: [],
  argumentBullets: [],
  strengths: [],
  weaknesses: [],
  summary: 'A warrantless dog sniff at an apartment door.',
}

function document(filename: string) {
  return {
    filename,
    pages: 1,
    model: 'm',
    extractedText: 'text',
    suggestedTitle: '',
    modelOutput: '',
    structuredBrief: analysis,
  }
}

describe('reading the record after a failed read', () => {
  it('still shows the review of the read that succeeds', async () => {
    harness.prepare.mockRejectedValueOnce(new Error('The opposing brief could not be drafted.'))
    const view = render(createElement(HearingInitView, { id: 'hearing-1' }))
    const inputs = view.container.querySelectorAll<HTMLInputElement>('input[type="file"]')
    fireEvent.change(inputs[0]!, { target: { files: [new File(['a'], 'a.pdf')] } })
    fireEvent.change(inputs[1]!, { target: { files: [new File(['b'], 'b.pdf')] } })
    fireEvent.click(screen.getByRole('checkbox', { name: /I will use only public/i }))

    fireEvent.click(screen.getByRole('button', { name: /read the record/i }))
    await waitFor(() =>
      expect(screen.getByText(/read the record again, or replace the brief/i)).toBeInTheDocument(),
    )
    // No offer to start without a review: nothing has been read yet.
    expect(screen.queryByText(/without the pre-argument review/i)).not.toBeInTheDocument()

    // The second read succeeds and the session is now under review.
    harness.prepare.mockResolvedValueOnce(undefined)
    fireEvent.click(screen.getByRole('button', { name: /read the record/i }))
    await act(async () => {
      harness.state = {
        ...harness.state,
        sessions: {
          'hearing-1': {
            status: 'reviewing',
            plaintiff: document('a.pdf'),
            defense: document('b.pdf'),
          },
        },
      }
      view.rerender(createElement(HearingInitView, { id: 'hearing-1' }))
    })

    expect(screen.getByText('Record analysis before you argue')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /begin argument/i })).toBeInTheDocument()
  })
})
