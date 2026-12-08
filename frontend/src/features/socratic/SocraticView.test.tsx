import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useHistoryStore } from '../../stores/historyStore'
import { SocraticView } from './SocraticView'

const { tutorMutate, saveMutate } = vi.hoisted(() => ({
  tutorMutate: vi.fn(),
  saveMutate: vi.fn(),
}))

// The history store destructures `error` off every response, so a bare vi.fn()
// returning undefined makes it log a persistence failure that has nothing to do
// with what this test is checking. Inlined because vi.mock factories are
// hoisted above any const they would otherwise close over.
vi.mock('../../api/client', () => ({
  apiClient: {
    GET: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
    POST: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
    PATCH: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
    DELETE: vi.fn(() => Promise.resolve({ data: undefined, error: undefined })),
  },
}))

vi.mock('../../api/hooks/useSocraticTutor', () => ({
  useSocraticTutor: () => ({
    mutateAsync: tutorMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
}))

vi.mock('../../api/hooks/useSocraticSession', () => ({
  useSocraticSession: () => ({ data: undefined, isLoading: false }),
  useSaveSocraticSession: () => ({ mutateAsync: saveMutate }),
}))

describe('SocraticView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    saveMutate.mockResolvedValue(undefined)
    useHistoryStore.setState({
      byMode: {
        hearing: [],
        research: [],
        'judge-search': [],
        socratic: [
          {
            id: 'socratic-1',
            title: 'Untitled Socratic session',
            bucket: 'today',
            pinned: false,
            started: false,
          },
        ],
      },
    })
  })

  it('starts from a topic and advances one answer into an adaptive follow-up', async () => {
    const user = userEvent.setup()
    tutorMutate
      .mockResolvedValueOnce({
        feedback: null,
        question: 'Which contacts connect the defendant to the forum?',
        source: 'model',
      })
      .mockResolvedValueOnce({
        feedback: 'You identified purposeful direction; now connect it to the claim.',
        question: 'How does the claim arise from those contacts?',
        source: 'model',
      })

    render(<SocraticView id="socratic-1" />)

    await user.type(screen.getByLabelText(/topic or proposition/i), 'jurisdiction')
    await user.click(screen.getByRole('radio', { name: /application/i }))
    await user.click(screen.getByRole('checkbox', { name: /public, synthetic/i }))
    await user.click(screen.getByRole('button', { name: /begin questioning/i }))

    expect(
      await screen.findByRole('heading', {
        name: 'Which contacts connect the defendant to the forum?',
      }),
    ).toBeInTheDocument()
    expect(useHistoryStore.getState().byMode.socratic[0]).toEqual(
      expect.objectContaining({ started: true, query: 'jurisdiction' }),
    )

    await user.type(screen.getByLabelText(/your answer/i), 'Shipped goods into the forum.')
    await user.click(screen.getByRole('button', { name: /submit answer/i }))

    expect(await screen.findByText(/purposeful direction/i)).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'How does the claim arise from those contacts?' }),
    ).toBeInTheDocument()
    expect(tutorMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        topic: 'jurisdiction',
        focus: 'application',
        exchanges: [
          expect.objectContaining({
            question: 'Which contacts connect the defendant to the forum?',
            answer: 'Shipped goods into the forum.',
          }),
        ],
      }),
    )
  })
})
